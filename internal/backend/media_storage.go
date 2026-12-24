package backend

import (
	"bytes"
	"context"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	cos "github.com/tencentyun/cos-go-sdk-v5"
)

// Images retain server:<uuid> identifiers. Only the storage location changes.
// All clients read through the same-origin /media endpoint, including private COS buckets.
type mediaStorage struct {
	directory string
	cos       *cos.Client
	prefix    string
}

func newMediaStorage() (*mediaStorage, error) {
	s := &mediaStorage{directory: mediaDirectory()}
	switch env("MEDIA_STORAGE", "local") {
	case "local":
		return s, nil
	case "cos":
	default:
		return nil, fmt.Errorf("MEDIA_STORAGE must be local or cos")
	}
	bucket, region := os.Getenv("COS_BUCKET"), os.Getenv("COS_REGION")
	secretID, secretKey := os.Getenv("COS_SECRET_ID"), os.Getenv("COS_SECRET_KEY")
	if !regexp.MustCompile(`^[a-z0-9][a-z0-9-]*-[0-9]+$`).MatchString(bucket) || !regexp.MustCompile(`^[a-z][a-z0-9-]+$`).MatchString(region) {
		return nil, fmt.Errorf("COS_BUCKET and COS_REGION must identify a valid COS bucket and region")
	}
	if secretID == "" || secretKey == "" {
		return nil, fmt.Errorf("COS_SECRET_ID and COS_SECRET_KEY are required for COS storage")
	}
	prefix := strings.Trim(os.Getenv("COS_PREFIX"), "/")
	if prefix != "" {
		for _, part := range strings.Split(prefix, "/") {
			if !regexp.MustCompile(`^[A-Za-z0-9_-]+$`).MatchString(part) {
				return nil, fmt.Errorf("COS_PREFIX must contain slash-separated letters, digits, underscores or hyphens")
			}
		}
		prefix += "/"
	}
	endpoint, _ := url.Parse("https://" + bucket + ".cos." + region + ".myqcloud.com")
	s.cos = cos.NewClient(&cos.BaseURL{BucketURL: endpoint}, &http.Client{
		Timeout:       12 * time.Second,
		CheckRedirect: func(_ *http.Request, _ []*http.Request) error { return http.ErrUseLastResponse },
		Transport:     &cos.AuthorizationTransport{SecretID: secretID, SecretKey: secretKey, SessionToken: os.Getenv("COS_SESSION_TOKEN")},
	})
	// Retrying a successful PUT with a lost response and forbid-overwrite would report a false conflict.
	s.cos.Conf.RetryOpt.Count = 0
	s.prefix = prefix
	return s, nil
}

func imageContentType(ext string) string {
	return map[string]string{"jpg": "image/jpeg", "png": "image/png", "webp": "image/webp"}[ext]
}
func (s *mediaStorage) put(ctx context.Context, id, ext string, data []byte) {
	if s.cos != nil {
		// Prevent collisions with files created before the switch to COS, too.
		if _, err := os.Stat(filepath.Join(s.directory, id)); err == nil {
			panic(apiError{409, "图片编号已存在，请重新选择图片"})
		} else if !os.IsNotExist(err) {
			must(err)
		}
		headers := http.Header{"X-Cos-Forbid-Overwrite": {"true"}}
		response, err := s.cos.Object.Put(ctx, s.prefix+id, bytes.NewReader(data), &cos.ObjectPutOptions{ObjectPutHeaderOptions: &cos.ObjectPutHeaderOptions{
			ContentType: imageContentType(ext), CacheControl: "public, max-age=86400", XOptionHeader: &headers,
		}})
		if err != nil {
			if response != nil && response.StatusCode == http.StatusConflict {
				panic(apiError{409, "图片编号已存在，请重新选择图片"})
			}
			panic(apiError{502, "COS 图片上传失败，请检查服务端存储配置后重试"})
		}
		return
	}
	must(os.MkdirAll(s.directory, 0750))
	file, err := os.OpenFile(filepath.Join(s.directory, id), os.O_WRONLY|os.O_CREATE|os.O_EXCL, 0640)
	if os.IsExist(err) {
		panic(apiError{409, "图片编号已存在，请重新选择图片"})
	}
	must(err)
	_, err = file.Write(data)
	closeErr := file.Close()
	if err != nil || closeErr != nil {
		_ = os.Remove(filepath.Join(s.directory, id))
		must(err)
		must(closeErr)
	}
}

func (s *mediaStorage) serve(w http.ResponseWriter, r *http.Request) {
	id := r.PathValue("id")
	if !imageID.MatchString(id) {
		http.NotFound(w, r)
		return
	}
	// Existing local uploads remain readable after enabling COS.
	file, err := os.Open(filepath.Join(s.directory, id))
	if err == nil {
		defer file.Close()
		info, err := file.Stat()
		must(err)
		w.Header().Set("X-Content-Type-Options", "nosniff")
		w.Header().Set("Cache-Control", "public, max-age=86400")
		http.ServeContent(w, r, id, info.ModTime(), file)
		return
	}
	if !os.IsNotExist(err) {
		must(err)
	}
	if s.cos == nil {
		panic(apiError{404, "图片不存在"})
	}
	extra := http.Header{}
	if value := r.Header.Get("If-None-Match"); value != "" {
		extra.Set("If-None-Match", value)
	}
	response, err := s.cos.Object.Get(r.Context(), s.prefix+id, &cos.ObjectGetOptions{
		Range: r.Header.Get("Range"), IfModifiedSince: r.Header.Get("If-Modified-Since"), XOptionHeader: &extra,
	})
	if response != nil && response.Body != nil {
		defer response.Body.Close()
	}
	if err != nil {
		if response != nil {
			switch response.StatusCode {
			case 404:
				panic(apiError{404, "图片不存在"})
			case 304:
				w.Header().Set("Cache-Control", "public, max-age=86400")
				w.Header().Set("ETag", response.Header.Get("ETag"))
				w.WriteHeader(304)
				return
			case 416:
				w.Header().Set("Content-Range", response.Header.Get("Content-Range"))
				w.WriteHeader(416)
				return
			}
		}
		panic(apiError{502, "COS 图片读取失败，请稍后重试"})
	}
	w.Header().Set("Content-Type", imageContentType(strings.TrimPrefix(filepath.Ext(id), ".")))
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.Header().Set("Cache-Control", "public, max-age=86400")
	for _, name := range []string{"Content-Length", "Content-Range", "Accept-Ranges", "ETag", "Last-Modified"} {
		if value := response.Header.Get(name); value != "" {
			w.Header().Set(name, value)
		}
	}
	w.WriteHeader(response.StatusCode)
	if r.Method != http.MethodHead {
		_, _ = io.Copy(w, response.Body)
	}
}
