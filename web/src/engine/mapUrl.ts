/** Address of a Google Maps search (documented "Maps URLs" format, no key needed). */
export function mapUrl(query: string): string {
  return `https://www.google.com/maps/search/?${new URLSearchParams({ api: "1", query })}`;
}
