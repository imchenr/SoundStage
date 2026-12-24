import type {
  AdminSnapshot,
  ControlRequest,
  Program,
  Judge,
  VoteAdjustment,
} from "../shared/types";
export type Toast = (message: string) => void;
export type Send = (
  request: ControlRequest,
  force?: boolean,
) => Promise<boolean>;
export interface Confirmation {
  title: string;
  body: string;
  action: ControlRequest;
}
export type DialogItem = Partial<Program & Judge> &
  Partial<Confirmation> & {
    expected?: VoteAdjustment;
    name?: string;
    id?: string;
  };
export interface DialogState {
  type: string;
  item?: DialogItem | string;
  epoch: string;
}
export type Show = (type: string, item?: DialogItem | string) => void;
export interface AdminProps {
  d: AdminSnapshot;
  show: Show;
  send: Send;
  toast: Toast;
}
export interface Connection<T> {
  data: T | null;
  online: boolean;
  error: string;
  enter(password: string): Promise<void>;
  logout(): Promise<void>;
  login: boolean;
}
