export function escapeMalformedPath(url: string): string {
  if (!url.startsWith('/api/partner/')) return url
  const [path = ''] = url.split('?', 1)
  try {
    decodeURIComponent(path)
    return url
  } catch {
    return path.replaceAll('%', '%25') + url.slice(path.length)
  }
}
