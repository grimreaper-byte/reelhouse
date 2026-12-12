// A streamed GET with XMLHttpRequest: Vega's fetch gives the body only at the end, but XHR's progress events carry the
// text as it arrives (seen in the Stage 1 spike), which is what the live update stream needs.

import {OpenStream} from './liveUpdates';

export const xhrStream: OpenStream = (url, headers, on) => {
  const xhr = new XMLHttpRequest();
  let seen = 0;
  let over = false;
  const pull = () => {
    const text = xhr.responseText ?? '';
    if (text.length > seen) {
      const chunk = text.slice(seen);
      seen = text.length;
      on.chunk(chunk);
    }
  };
  const finish = (status: number | null) => {
    if (over) return;
    over = true;
    on.end(status);
  };
  xhr.open('GET', url);
  for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
  xhr.onprogress = () => {
    if (!over) pull();
  };
  xhr.onreadystatechange = () => {
    if (over || xhr.readyState !== 4) return;
    pull();
    finish(xhr.status || null);
  };
  xhr.onerror = () => finish(null);
  xhr.ontimeout = () => finish(null);
  xhr.send();
  return {
    close: () => {
      over = true;
      xhr.abort();
    },
  };
};
