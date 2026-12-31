// General, Transcoder and Metadata settings tabs.
import { h, icon } from '../../dom.js';
import { api } from '../../api.js';
import { toast, statusPill } from '../../components.js';
import { refreshLibraries } from '../../app.js';
import { state } from '../../state.js';
import { render } from '../../router.js';
import { searchUrl } from '../../request-search.js';
import { panel, textField, selectField, checkField, saveButton, actionButton, loadSettings } from './form.js';

/** The Search button admins have on each request: the website it opens, its own address for another one, and what's searched for. */
function requestSearchFields(saved, sites) {
  const site = selectField('Search button on each request', [
    { id: '', label: 'No button' }, ...sites, { id: 'custom', label: 'Another website…' },
  ], saved.site, {
    hint: 'Looks the movie or TV show up on a website, in a new tab. Only admins see it, on the Requests page of the web app.',
    onChange: () => update(),
  });
  const url = textField('Search address', saved.url, {
    placeholder: 'https://www.example.com/search?q=', mono: true,
    hint: 'Search for anything on the website, then copy the address up to where your words start. The title goes on the end.',
  });
  const what = selectField('Search for', [{ id: 'year', label: 'Title and year' }, { id: 'title', label: 'Title only' }], saved.year ? 'year' : 'title', {
    onChange: () => update(),
  });
  const example = h('a', { target: '_blank', rel: 'noopener noreferrer' });
  const exampleLine = h('p.hint.search-example', 'Try it: ', example);
  // What the button would open for a well-known film, as it's set now, saved or not.
  function update() {
    const custom = site.value === 'custom';
    url.el.hidden = !custom;
    what.el.hidden = !site.value;
    const typed = url.value && !url.value.includes('://') ? `https://${url.value}` : url.value;
    const address = custom ? typed : sites.find((x) => x.id === site.value)?.url;
    const opens = address && searchUrl({ url: address, year: what.value === 'year' }, { title: 'Heat', year: 1995 });
    exampleLine.hidden = !/^https?:/i.test(opens || '') || !URL.canParse(opens);
    if (exampleLine.hidden) return;
    example.href = opens;
    example.textContent = opens;
  }
  url.input.addEventListener('input', update);
  update();
  return {
    els: [site.el, url.el, what.el, exampleLine],
    get value() {
      return { site: site.value, year: what.value === 'year', ...(site.value === 'custom' ? { url: url.value } : {}) };
    },
  };
}

export async function generalTab(ctx) {
  const { settings: s, options, untrustedProxySeen } = await loadSettings(ctx.signal);
  const name = textField('Server name', s.serverName, { hint: 'Shown on the sign-in page.' });
  const port = textField('Port', s.port, { type: 'number', min: 1, max: 65535, hint: 'The web address will change to the new port right after saving.' });
  const downloads = checkField('Allow downloads', s.allowDownloads, { hint: 'Lets signed-in users download the original files.' });
  const interval = textField('Scan libraries every (minutes)', s.scanIntervalMinutes, { type: 'number', min: 0, hint: '0 turns periodic scanning off.' });
  const watch = checkField('Watch library folders for changes', s.watchFolders, { hint: 'New files appear within a minute without waiting for the next scan.' });
  const trustProxy = checkField('Behind a reverse proxy', s.trustProxy, { hint: 'Only enable if you run Caddy, nginx or the like in front of Reelhouse, on this computer, your home network or a VPN. Takes effect after a restart.' });
  // Until it's on, everyone coming through the proxy counts as away from home (Reelhouse sees only the proxy's address).
  const proxySeen = untrustedProxySeen && !s.trustProxy
    ? h('p.hint.proxy-seen', 'Reelhouse has seen requests come through a reverse proxy since it started. If that proxy is yours, turn this on, so Reelhouse can tell who is at home: until then everyone coming through it counts as away from home.')
    : null;
  // The masked key (or nothing): finding films to ask for needs one, so without it Requests is off and the box says so.
  const noKey = !s.tmdbApiKey;
  const requests = checkField('Let people request movies and TV shows', s.requestsEnabled && !noKey, {
    disabled: noKey,
    hint: 'Adds Requests to the sidebar, where anyone signed in can ask for a movie or TV show that isn’t on the server and see what others asked for. Turned off, it’s hidden for everyone and the list is kept.',
  });
  const requestsLimit = textField('Most requests waiting per person', s.requestsLimit || 0, {
    type: 'number', min: 0, max: 1000,
    hint: '0 for no limit. Admins aren’t limited. A request stops counting once it arrives or it’s removed.',
  });
  const requestSearch = requestSearchFields(s.requestsSearch, options.requestSites);
  const comingSoon = checkField('Show Coming soon on Home', s.comingSoon && !noKey, {
    disabled: noKey,
    hint: 'A row at the end of everyone’s Home with movies and TV shows out in the next three months, from TMDB. Each opens its page, where it can be requested while Requests is on. Movie dates are for cinemas in the metadata language’s country. Accounts with a content rating limit don’t get it.',
  });
  const allLanguages = checkField('Include titles in other languages', s.comingSoonAllLanguages, {
    disabled: noKey,
    hint: 'Movies and TV shows made in any language, from anywhere in the world. Turned off, only those made in English or in the metadata language are shown.',
  });

  return h('div',
    h('h2', 'General'),
    h('p.lead', 'Basic server settings.'),
    panel('Server', null, name.el, port.el, downloads.el,
      h('div.panel-actions', saveButton('Save', () => ({ serverName: name.value, port: port.value, allowDownloads: downloads.value }), {
        after: (res) => {
          // The tab's title shows the name: follow a rename (other open tabs and apps pick it up when they next load).
          if (res.changed.includes('serverName')) {
            state.server.name = res.settings.serverName;
            document.title = `Reelhouse · ${state.server.name}`;
          }
          if (res.changed.includes('port')) {
            toast(`Moving to port ${port.value}…`);
            setTimeout(() => {
              location.href = `${location.protocol}//${location.hostname}:${port.value}/settings/general`;
            }, 1500);
          }
        },
      }))),
    panel('Requests',
      h('span', 'Requests uses TMDB to find movies and TV shows, which needs a free TMDB API key: get one from ',
        h('a', { href: 'https://www.themoviedb.org/settings/api', target: '_blank', rel: 'noopener' }, 'themoviedb.org'),
        ' and add it in ', h('a', { href: '/settings/metadata' }, 'Settings → Metadata'), '.'),
      noKey && h('div.callout', h('strong', 'No TMDB API key yet,'), ' so Requests is off. ',
        s.requestsEnabled ? 'Once a key is added it turns on by itself, and you can turn it off here.' : 'Once a key is added you can turn it on here.'),
      requests.el, requestsLimit.el, ...requestSearch.els,
      // Without a key the box isn't a choice: what's saved stays for when one is added.
      h('div.panel-actions', saveButton('Save', () => ({
        ...(noKey ? {} : { requestsEnabled: requests.value }), requestsLimit: requestsLimit.value, requestsSearch: requestSearch.value,
      })))),
    panel('Coming soon',
      noKey && h('span', 'This needs a TMDB API key too: add one in ', h('a', { href: '/settings/metadata' }, 'Settings → Metadata'), '.'),
      comingSoon.el, allLanguages.el,
      !noKey && h('div.panel-actions', saveButton('Save', () => ({ comingSoon: comingSoon.value, comingSoonAllLanguages: allLanguages.value })))),
    panel('Library scanning', null, interval.el, watch.el,
      h('div.panel-actions', saveButton('Save', () => ({ scanIntervalMinutes: interval.value, watchFolders: watch.value }), {
        after: () => refreshLibraries(),
      }))),
    panel('Advanced', null, trustProxy.el, proxySeen,
      h('div.panel-actions', saveButton('Save', () => ({ trustProxy: trustProxy.value })))),
  );
}

export async function transcoderTab(ctx) {
  const [{ settings: s, options }, status] = await Promise.all([
    loadSettings(ctx.signal),
    api.get('/api/admin/status', { signal: ctx.signal }),
  ]);
  const ff = status.ffmpeg || {};
  const encoder = selectField('Video encoder', options.encoders.map((e) => ({
    id: e.id,
    label: `${e.label}${ff.encoders && ff.encoders[e.id] === false ? ' — not available' : ff.encoders?.[e.id] ? ' ✓' : ''}`,
  })), s.encoder, { hint: 'Hardware encoders convert video much faster and use less CPU. Only working encoders are marked ✓.' });
  const vaapi = status.os === 'linux'
    ? textField('VAAPI device', s.vaapiDevice, { mono: true, hint: 'Render node used by the VAAPI encoder (Intel/AMD GPUs). In Docker, pass it through with “devices: /dev/dri:/dev/dri”.' })
    : null;
  const preset = selectField('Software encoder speed', ['ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 'medium'].map((p) => ({ id: p, label: p })), s.x264Preset, { hint: 'Faster = less CPU, slightly lower quality. Applies to libx264 only.' });
  const max = textField('Maximum simultaneous conversions', s.maxTranscodes, { type: 'number', min: 0, hint: '0 = unlimited.' });
  const tonemap = checkField('Convert HDR to SDR when transcoding', s.tonemapHdr, { hint: ff.filters?.zscale ? 'Keeps colors correct for HDR movies on normal screens.' : 'Your ffmpeg build lacks the zscale filter, so this has no effect.' });
  const remoteQuality = selectField('Default quality outside your home network', options.qualities.map((q) => ({ id: q.id, label: q.label })), s.remoteQuality, { hint: 'Remote viewers start at this quality (they can change it in the player). Original saves the server from converting what a device can play as it is, but needs as much upload speed as the file does: if yours can’t keep up, pick something lower.' });
  const dir = textField('Temporary folder for conversions', s.transcodeDir, { placeholder: 'Default (inside the data folder)', hint: 'A fast SSD helps. Reelhouse works in a “reelhouse-transcode” subfolder and cleans it up automatically.' });
  const ffmpegPath = textField('ffmpeg path', s.ffmpegPath, { placeholder: 'ffmpeg (from PATH)', mono: true });
  const ffprobePath = textField('ffprobe path', s.ffprobePath, { placeholder: 'ffprobe (from PATH)', mono: true });
  const capsBox = h('dl.kv',
    h('dt', 'ffmpeg'), h('dd', ff.error ? statusPill(false, ff.error) : ff.ffmpeg || '—'),
    h('dt', 'Encoders'), h('dd', Object.entries(ff.encoders || {}).filter(([, ok]) => ok).map(([k]) => k).join(', ') || '—'),
    h('dt', 'HDR tone mapping'), h('dd', ff.filters?.zscale && ff.filters?.tonemap ? 'Supported' : 'Not supported'),
  );
  const detectAgain = actionButton('Detect again', async () => {
    await api.post('/api/admin/ffmpeg/detect');
    toast('Detection finished');
    render();
  }, { icon: icon('refresh', 16) });
  return h('div',
    h('h2', 'Transcoder'),
    h('p.lead', 'When a device can’t play a file as-is, Reelhouse converts it on the fly with ffmpeg.'),
    gpuPanel(ff.gpu, status.container, detectAgain),
    panel('Conversion', null, encoder.el, vaapi?.el, preset.el, max.el, tonemap.el, remoteQuality.el, dir.el,
      h('div.panel-actions', saveButton('Save', () => ({
        encoder: encoder.value,
        ...(vaapi ? { vaapiDevice: vaapi.value } : {}),
        x264Preset: preset.value,
        maxTranscodes: max.value,
        tonemapHdr: tonemap.value,
        remoteQuality: remoteQuality.value,
        transcodeDir: dir.value,
      })))),
    panel('ffmpeg', 'Reelhouse needs ffmpeg and ffprobe. Leave the paths empty to use the ones on your PATH.',
      capsBox, h('div', { style: { height: '16px' } }), ffmpegPath.el, ffprobePath.el,
      h('div.panel-actions',
        saveButton('Save', () => ({ ffmpegPath: ffmpegPath.value, ffprobePath: ffprobePath.value })),
      )),
  );
}

const LEVEL_PILL = {
  ok: () => statusPill(true, 'Working'),
  warn: () => statusPill('warn', 'Needs attention'),
  info: () => statusPill(null, 'Note'),
};

const IGPU_LABEL = { true: 'has integrated graphics', false: 'no integrated graphics', null: '' };

function gpuPanel(gpu, container, detectAgain) {
  const gpus = gpu?.gpus || [];
  const findings = gpu?.findings || [];
  const cpu = gpu?.cpu;
  return panel('Hardware acceleration',
    container
      ? 'Graphics chips this container can use for converting video. GPUs must be passed in from the host.'
      : 'Graphics chips Reelhouse can use for converting video.',
    h('dl.kv', { style: { marginBottom: '14px' } },
      cpu && [h('dt', 'Processor'), h('dd', [cpu.name, IGPU_LABEL[cpu.integratedGraphics]].filter(Boolean).join(' · '))],
      gpus.map((g) => [h('dt', g.vendor ? `${g.vendor} GPU` : 'GPU'), h('dd', `${g.name}${g.driver ? ` · driver ${g.driver}` : ''}`)]),
      !gpus.length && [h('dt', 'GPU'), h('dd', container ? 'None visible inside the container' : 'None detected')],
    ),
    h('div.list', findings.map((f) => h('div.list-row',
      LEVEL_PILL[f.level]?.() || null,
      h('div.grow', h('div.title', f.text), f.hint && h('div.hint', f.hint)),
    ))),
    h('p.hint', { style: { marginTop: '12px' } }, 'Setup guides for Docker, Proxmox, TrueNAS, OpenMediaVault and Windows are in ', h('code', 'docs/gpu.md'), ' in the Reelhouse folder.'),
    h('div.panel-actions', detectAgain),
  );
}

export async function metadataTab(ctx) {
  const [{ settings: s }, { libraries }] = await Promise.all([
    loadSettings(ctx.signal),
    api.get('/api/libraries', { signal: ctx.signal }),
  ]);
  const key = textField('TMDB API key', s.tmdbApiKey, { secret: true, hint: 'Either the "API Key" or the "API Read Access Token" from your TMDB account settings.' });
  const lang = textField('Metadata language', s.metadataLanguage, { placeholder: 'en-US', hint: 'Language and region code, e.g. en-US, de-DE, fr-FR, es-MX. The region also picks whose content ratings titles get (en-GB: the UK’s), or the US rating where there’s none.' });
  const local = checkField('Prefer local artwork', s.preferLocalArtwork, { hint: 'Use poster.jpg / fanart.jpg next to your files instead of downloaded images.' });
  return h('div',
    h('h2', 'Metadata'),
    h('p.lead', 'Posters, descriptions, cast and ratings come from The Movie Database (TMDB). It’s free — you only need an API key.'),
    panel('The Movie Database',
      null,
      h('ol.steps',
        h('li', 'Create a free account at ', h('a', { href: 'https://www.themoviedb.org/signup', target: '_blank', rel: 'noopener', style: { color: 'var(--accent)' } }, 'themoviedb.org'), '.'),
        h('li', 'Open ', h('a', { href: 'https://www.themoviedb.org/settings/api', target: '_blank', rel: 'noopener', style: { color: 'var(--accent)' } }, 'Settings → API'), ' and request a developer key (personal use).'),
        h('li', 'Paste the key below and save. Your libraries refresh automatically.'),
      ),
      key.el, lang.el, local.el,
      h('div.panel-actions',
        saveButton('Save', () => ({ tmdbApiKey: key.input.value.trim(), metadataLanguage: lang.value || 'en-US', preferLocalArtwork: local.value })),
        actionButton('Test key', async () => {
          await api.post('/api/admin/tmdb/test');
          toast('The key works');
        }),
      )),
    libraries.length ? panel('Refresh', 'Re-download metadata for every item in a library (keeps your watch history).',
      h('div.list', libraries.map((l) => h('div.list-row',
        h('div.grow', h('div.title', l.name), h('div.sub', `${l.count} items`)),
        actionButton('Refresh all', async () => {
          await api.post(`/api/libraries/${l.id}/refresh-metadata`);
          toast(`Refreshing ${l.name}`);
        }),
      )))) : null,
    panel('Without an API key', null, h('p.hint', { style: { margin: 0 } },
      'Reelhouse still works: titles and years come from your file names, and it reads Kodi-style .nfo files and poster.jpg/fanart.jpg next to your media. Name files like ',
      h('code', 'Movies/Heat (1995)/Heat (1995).mkv'), ' and ', h('code', 'TV/Show Name/Season 01/Show Name - S01E01.mkv'), '.')),
  );
}
