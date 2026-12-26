"use client";

import useSWR from "swr";
import { fetcher } from "./api";

export interface Site {
  /** True when members may show their work to other people. */
  publishing: boolean;
  /** `invite` means an account needs an invitation code and there are no guests. */
  signup: "open" | "invite";
  /** Where to write to whoever runs this server, when they have said. */
  contact: string | null;
  /** True when this server sends mail: addresses are confirmed by a link, and so are lost passwords. */
  mail: boolean;
  /** True when nothing real is generated: every result is a ready-made sample. */
  demo: boolean;
  /** True when Supercomputer is a scripted stand-in. Always so on a public server, also when `demo` is false. */
  superDemo: boolean;
}

/** Until the answer arrives, nothing that the server might refuse is offered. */
const UNKNOWN: Site = { publishing: false, signup: "open", contact: null, mail: false, demo: false, superDemo: false };

/** How this server is run. It only changes when the server restarts, so one read is enough. */
export function useSite(): Site & { ready: boolean } {
  const { data } = useSWR<Site>("/api/site", fetcher, { revalidateOnFocus: false, revalidateIfStale: false });
  return { ...(data ?? UNKNOWN), ready: !!data };
}

/** True when anybody can start here, as a guest too. False by invitation, and until the answer arrives. */
export function useOpenToAll(): boolean {
  const { ready, signup } = useSite();
  return ready && signup === "open";
}

/** True when a member's own link can bring a friend in. Where accounts need an invitation code it cannot. */
export const useFriendLinks = useOpenToAll;
