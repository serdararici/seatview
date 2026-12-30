"use client";

// Link into a venue page. The 3D code is large, so it is not prefetched just
// because the link is on screen, only once someone points at it or focuses it.

import Link from "next/link";
import { useRouter } from "next/navigation";
import type { ComponentProps } from "react";

type Props = Omit<ComponentProps<typeof Link>, "href" | "prefetch"> & { href: string };

export default function VenueLink({ href, ...rest }: Props) {
  const router = useRouter();
  const warm = () => router.prefetch(href);
  return <Link href={href} prefetch={false} onPointerEnter={warm} onFocus={warm} {...rest} />;
}
