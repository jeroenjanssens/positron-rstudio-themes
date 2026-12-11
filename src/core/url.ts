/** Turn GitHub page URLs (blob/raw) into raw file URLs that allow CORS. */
export function rawUrl(url: string): string {
  const blob = /^https:\/\/github\.com\/([^/]+)\/([^/]+)\/(?:blob|raw)\/(.+)$/.exec(url.trim());
  if (blob) return `https://raw.githubusercontent.com/${blob[1]}/${blob[2]}/${blob[3]}`;
  const gist = /^https:\/\/gist\.github\.com\/([^/]+)\/([0-9a-f]+)\/?$/.exec(url.trim());
  if (gist) return `https://gist.githubusercontent.com/${gist[1]}/${gist[2]}/raw`;
  return url.trim();
}
