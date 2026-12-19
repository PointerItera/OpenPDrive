import { createContext, useContext, useEffect, useState, ReactNode } from "react";
import { defaultOpts, send } from "../../api/request";
import { useAppDispatch } from "../../redux/hooks";

interface Status {
  latest: number;
  total: number;
  unread: number;
  version: string;
}

const Feed = createContext<{ status?: Status; disconnected: boolean }>({ disconnected: false });
export const useAnnouncements = () => useContext(Feed);

export function AnnouncementProvider({ userId, children }: { userId?: string; children: ReactNode }) {
  const dispatch = useAppDispatch();
  const [status, setStatus] = useState<Status>();
  const [disconnected, setDisconnected] = useState(false);
  useEffect(() => {
    setStatus(undefined);
    if (!userId) return;
    let since = "";
    let retry = 1000;
    let timer: number;
    const controller = new AbortController();
    const { signal } = controller;
    const watch = async () => {
      try {
        const next = await dispatch(
          send<Status>(
            "/announcements/watch",
            { params: { since }, signal, timeout: 35000 },
            { ...defaultOpts, bypassSnackbar: () => true },
          ),
        );
        if (signal.aborted) return;
        if (!next?.version) throw new Error("Unavailable");
        if (since !== next.version) setStatus(next);
        since = next.version;
        setDisconnected(false);
        retry = 1000;
        timer = window.setTimeout(watch, 0);
      } catch {
        if (signal.aborted) return;
        setDisconnected(true);
        timer = window.setTimeout(watch, retry);
        retry = Math.min(retry * 2, 15000);
      }
    };
    void watch();
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [userId, dispatch]);
  return <Feed.Provider value={{ status, disconnected }}>{children}</Feed.Provider>;
}
