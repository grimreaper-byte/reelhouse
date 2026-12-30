// The Search button admins have on each request (views/requests.js), and its example in Settings → General: a website's
// search address with the title put on its end. `search` is { url, year }: with the year too, or the title alone.

export function searchUrl(search, { title, year }) {
  return search.url + encodeURIComponent([title, search.year && year].filter(Boolean).join(' '));
}
