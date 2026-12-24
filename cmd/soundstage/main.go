package main

import (
	"context"
	"fmt"
	"os"
	"os/signal"
	"soundstage/internal/backend"
	"syscall"
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	role := "judge"
	if len(os.Args) > 1 {
		role = os.Args[1]
	}
	var err error
	if role == "migrate" {
		err = backend.Migrate(ctx)
		if err == nil {
			fmt.Println("PostgreSQL · judge / vote 已就绪")
		}
	} else {
		err = backend.Run(ctx, role)
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}
