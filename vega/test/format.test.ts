import {Item, ItemDetails, MediaInfo} from '../src/api/types';
import {
  channelNumber,
  channelsLabel,
  countLabel,
  defaultSubtitle,
  episodeLabel,
  factLines,
  fileDetails,
  formatDay,
  formatDuration,
  formatPosition,
  formatSize,
  hereLine,
  initials,
  isWatched,
  landscapeLines,
  languageName,
  libraryIconName,
  metaLine,
  nothingFound,
  otherMoviesNote,
  pageTitle,
  partLine,
  playerTime,
  posterTitle,
  progressOf,
  qualityLabels,
  remaining,
  resumePoint,
  sizedImagePath,
  timeAgo,
  trackName,
  unwatchedCount,
  versionDetails,
  watchedByLine,
  watchedByNames,
  watchedByPeople,
  backdropOf,
} from '../src/ui/format';

const movie = (extra: Partial<Item> = {}): Item => ({id: 1, type: 'movie', title: 'The Film', ...extra});
const episode = (extra: Partial<Item> = {}): Item => ({
  id: 2,
  type: 'episode',
  title: 'Pilot',
  seasonNumber: 1,
  episodeNumber: 3,
  ...extra,
});

describe('times and sizes', () => {
  it('words durations, never as 0 min', () => {
    expect(formatDuration(6720)).toBe('1 h 52 min');
    expect(formatDuration(2700)).toBe('45 min');
    expect(formatDuration(10)).toBe('1 min');
    expect(formatDuration(0)).toBeNull();
    expect(formatDuration(null)).toBeNull();
  });

  it('shows positions as a clock', () => {
    expect(formatPosition(754)).toBe('12:34');
    expect(formatPosition(3723)).toBe('1:02:03');
    expect(formatPosition(-5)).toBe('0:00');
  });

  it("shows the player's clock as the Android app's", () => {
    expect(playerTime(9)).toBe('00:09');
    expect(playerTime(754.9)).toBe('12:34');
    expect(playerTime(3723)).toBe('1:02:03');
    expect(playerTime(-5)).toBe('00:00');
  });

  it('says how long ago', () => {
    const now = 10 * 86400 * 1000;
    expect(timeAgo(now - 30_000, now)).toBe('just now');
    expect(timeAgo(now - 12 * 60_000, now)).toBe('12 min ago');
    expect(timeAgo(now - 3 * 3600_000, now)).toBe('3 hr ago');
    expect(timeAgo(now - 30 * 3600_000, now)).toBe('yesterday');
    expect(timeAgo(now - 5 * 86400_000, now)).toBe('5 days ago');
  });

  it('words file sizes', () => {
    expect(formatSize(4.24e9)).toBe('4.2 GB');
    expect(formatSize(350e6)).toBe('350 MB');
    expect(formatSize(1000)).toBe('1 MB');
  });
});

describe('where to start and how far through', () => {
  it('resumes, unless within the last 30 s', () => {
    expect(resumePoint(movie({duration: 6000, state: {position: 1200}}))).toBe(1200);
    expect(resumePoint(movie({duration: 6000, state: {position: 5980}}))).toBe(0);
    expect(resumePoint(movie({duration: 6000}))).toBe(0);
    expect(resumePoint(movie({state: {position: 90}}))).toBe(90);
  });

  it('gives no progress for unstarted or watched items', () => {
    expect(progressOf(movie({duration: 1000, state: {position: 250}}))).toBe(0.25);
    expect(progressOf(movie({duration: 1000, state: {position: 250, watched: true}}))).toBe(0);
    expect(progressOf(movie({duration: 0, state: {position: 250}}))).toBe(0);
    expect(progressOf(movie({duration: 100, state: {position: 250}}))).toBe(1);
  });

  it('counts a show as watched when every episode is', () => {
    expect(isWatched(movie({state: {watched: true}}))).toBe(true);
    expect(isWatched(movie())).toBe(false);
    const show = (leafCount: number, viewedLeafCount: number) =>
      ({id: 3, type: 'show', title: 'S', leafCount, viewedLeafCount}) as Item;
    expect(isWatched(show(10, 10))).toBe(true);
    expect(isWatched(show(10, 9))).toBe(false);
    expect(isWatched(show(0, 0))).toBe(false);
    expect(unwatchedCount(show(10, 4))).toBe(6);
    expect(unwatchedCount(movie())).toBe(0);
  });

  it('says how much is left of something started', () => {
    expect(remaining(movie({duration: 6000, state: {position: 2880}}))).toBe('52 min left');
    expect(remaining(movie({duration: 6000}))).toBeNull();
    expect(remaining(movie({duration: 6000, state: {position: 2880, watched: true}}))).toBeNull();
  });
});

describe('card lines', () => {
  it('labels episodes, double ones too', () => {
    expect(episodeLabel(episode())).toBe('S1 · E3');
    expect(episodeLabel(episode({episodeEnd: 4}))).toBe('S1 · E3–4');
    expect(episodeLabel(movie())).toBeNull();
  });

  it("puts the show's name on an episode's poster", () => {
    expect(posterTitle(episode({show: {id: 9, title: 'The Show'}}))).toBe('The Show');
    expect(posterTitle(episode())).toBe('Pilot');
    expect(posterTitle(movie())).toBe('The Film');
  });

  it('chooses the line under a card', () => {
    expect(defaultSubtitle(movie({year: 1999}))).toBe('1999');
    expect(defaultSubtitle(episode({show: {id: 9, title: 'The Show'}}))).toBe('S1 · E3 · Pilot');
    expect(defaultSubtitle(episode())).toBe('S1 · E3');
    expect(defaultSubtitle({id: 4, type: 'season', title: 'Season 1', leafCount: 1})).toBe('1 episode');
    expect(defaultSubtitle({id: 4, type: 'season', title: 'Season 1', show: {id: 9, title: 'S'}})).toBe('Season 1');
    expect(defaultSubtitle({id: 5, type: 'show', title: 'S', childCount: 3})).toBe('3 seasons');
    expect(defaultSubtitle(movie({newCount: 2}))).toBe('2 new');
  });

  it('gives a wide card the show, then the episode', () => {
    expect(landscapeLines(episode({show: {id: 9, title: 'The Show'}}))).toEqual(['The Show', 'S1 · E3 · Pilot']);
    expect(landscapeLines(episode())).toEqual(['Pilot', 'S1 · E3']);
  });
});

describe('watched by others', () => {
  it('names one, two or more people', () => {
    expect(watchedByNames(['sam'])).toBe('sam');
    expect(watchedByNames(['sam', 'jo'])).toBe('sam and jo');
    expect(watchedByNames(['sam', 'jo', 'al'])).toBe('sam and 2 others');
  });

  it('adds when', () => {
    const now = 10 * 86400_000;
    expect(watchedByLine(movie({watchedBy: ['sam'], watchedAt: now - 2 * 86400_000}), now)).toBe('sam · 2 days ago');
    expect(defaultSubtitle(movie({watchedBy: ['sam'], year: 1999}), now)).toBe('sam');
  });

  it('makes people from the names an older server sends', () => {
    expect(watchedByPeople(movie({watchedBy: ['sam', 'jo']}))).toEqual([
      {id: -1, username: 'sam'},
      {id: -2, username: 'jo'},
    ]);
    const users = [{id: 7, username: 'sam', hasAvatar: true}];
    expect(watchedByPeople(movie({watchedBy: ['sam'], watchedByUsers: users}))).toBe(users);
  });
});

describe('words', () => {
  it('counts', () => {
    expect(countLabel(1)).toBe('1 title');
    expect(countLabel(42)).toBe('42 titles');
  });

  it('makes initials', () => {
    expect(initials('John Ronald Doe')).toBe('JR');
    expect(initials('  sam ')).toBe('S');
    expect(initials('')).toBe('');
  });
});

describe('item pages', () => {
  it("writes a film's, a show's and an episode's line", () => {
    const d = (item: Item): ItemDetails => ({item});
    expect(metaLine(d(movie({year: 2006, duration: 6540, contentRating: 'PG', rating: 6.2})))).toBe(
      '2006 · 1 h 49 min · PG · ★ 6.2',
    );
    expect(metaLine(d({id: 5, type: 'show', title: 'S', year: 2022, childCount: 1, rating: 0}))).toBe('2022 · 1 season');
    expect(metaLine(d(episode({airDate: '2022-06-29', duration: 540})))).toBe('S1 · E3 · 2022-06-29 · 9 min');
    expect(metaLine(d({id: 4, type: 'season', title: 'Season 1', leafCount: 6}))).toBe('6 episodes');
  });

  it("titles a season's and an episode's page with the show", () => {
    expect(pageTitle({item: episode(), show: {id: 9, type: 'show', title: 'The Show'}})).toBe('The Show');
    expect(pageTitle({item: episode()})).toBe('Pilot');
    expect(pageTitle({item: movie()})).toBe('The Film');
  });

  it('picks the artwork behind the page', () => {
    expect(backdropOf({item: episode({images: {thumb: '/t', backdrop: '/b'}})})).toBe('/t');
    expect(
      backdropOf({item: {id: 4, type: 'season', title: 'S1'}, show: {id: 9, type: 'show', title: 'S', images: {backdrop: '/sb'}}}),
    ).toBe('/sb');
    expect(backdropOf({item: movie()})).toBeNull();
  });

  it('gives one quality badge per copy', () => {
    expect(qualityLabels(movie({videoResolution: '720p'}))).toEqual(['720p']);
    expect(
      qualityLabels(
        movie({
          versions: [
            {id: 1, label: '4K'},
            {id: 2, label: '1080p'},
            {id: 3, label: '1080p'},
          ],
        }),
      ),
    ).toEqual(['4K', '1080p']);
    expect(qualityLabels(movie())).toEqual([]);
  });

  it("describes a copy on one line", () => {
    expect(
      versionDetails({
        id: 1,
        label: '1080p',
        width: 1920,
        height: 1080,
        videoCodec: 'hevc',
        audioCodec: 'eac3',
        container: 'mkv',
        fileSize: 4.2e9,
        bitrate: 8.4e6,
      }),
    ).toBe('1920×1080 · HEVC · EAC3 · MKV · 4.2 GB · 8.4 Mbps');
  });

  it("lists a file's details", () => {
    const media: MediaInfo = {
      video: {codec: 'hevc', width: 3840, height: 2160, bitDepth: 10, hdr: 'hdr10'},
      audio: [
        {language: 'eng', codec: 'eac3', channels: 6},
        {language: 'fr', codec: 'aac', channels: 2, title: 'Commentary'},
      ],
      subtitles: [{language: 'en', title: 'English (SDH)'}, {language: 'da', title: 'Dansk'}],
      external: [{language: null}],
      container: 'mkv',
      fileSize: 577e6,
      bitrate: 0.7e6,
    };
    expect(fileDetails(media)).toEqual([
      ['Video', 'HEVC · 3840×2160 · 10-bit · HDR10'],
      ['Audio', 'English · EAC3 · 5.1\nFrench · AAC · Stereo · Commentary'],
      ['Subtitles', 'English (SDH), Danish Dansk, Unknown'],
      ['Container', 'MKV · 577 MB · 0.7 Mbps'],
    ]);
    expect(fileDetails({})).toEqual([]);
  });

  it('names a subtitle track without saying its language twice', () => {
    expect(trackName('English', 'English (SDH)')).toBe('English (SDH)');
    expect(trackName('French', 'Forced')).toBe('French Forced');
    expect(trackName('French', null)).toBe('French');
    expect(trackName(null, 'Signs')).toBe('Signs');
    expect(trackName(null, ' ')).toBe('Unknown');
  });

  it('names sound channels', () => {
    expect([1, 2, 6, 8, 3, 0, null].map(channelsLabel)).toEqual(['Mono', 'Stereo', '5.1', '7.1', '3 ch', null, null]);
  });
});

describe('languageName', () => {
  it('knows two- and three-letter codes of both kinds, and regions', () => {
    expect(languageName('en')).toBe('English');
    expect(languageName('ENG')).toBe('English');
    expect(languageName('ger')).toBe('German');
    expect(languageName('deu')).toBe('German');
    expect(languageName('pt-BR')).toBe('Portuguese');
    expect(languageName('chi')).toBe('Chinese');
  });

  it('shows an unknown code as it is, and nothing for none', () => {
    expect(languageName('xx')).toBe('XX');
    expect(languageName('und')).toBeNull();
    expect(languageName('')).toBeNull();
    expect(languageName(null)).toBeNull();
  });
});

describe('search', () => {
  it('knows when nothing was found', () => {
    expect(nothingFound({})).toBe(true);
    expect(nothingFound({movies: [], shows: [], episodes: [], people: []})).toBe(true);
    expect(nothingFound({people: [movie()]})).toBe(false);
  });
});

describe('person pages', () => {
  it("says what's on the server", () => {
    expect(hereLine([movie(), movie()])).toBe('2 movies on this server');
    expect(hereLine([movie(), {id: 5, type: 'show', title: 'S'}])).toBe('1 movie and 1 show on this server');
    expect(hereLine([])).toBe('No movies on this server');
  });

  it('writes dates as they are', () => {
    expect(formatDay('1971-05-30')).toBe('30 May 1971');
    expect(formatDay('1981-01-28')).toBe('28 Jan 1981');
    expect(formatDay('1981-13-28')).toBe('1981-13-28');
    expect(formatDay('soon')).toBe('soon');
  });

  it('lists what TMDB knows', () => {
    expect(factLines({birthday: '1981-01-28', age: 45, birthplace: 'Cedar Rapids, Iowa, USA'})).toEqual([
      'Born 28 Jan 1981 (age 45)',
      'in Cedar Rapids, Iowa, USA',
    ]);
    expect(factLines({birthday: '1930-01-01', deathday: '2000-01-01', age: 69})).toEqual([
      'Born 1 Jan 1930',
      'Died 1 Jan 2000 (aged 69)',
    ]);
    expect(factLines({birthplace: 'Leeds'})).toEqual(['Born in Leeds']);
  });

  it('says what part they had', () => {
    expect(partLine(1999, 'Neo')).toBe('1999 · as Neo');
    expect(partLine(2003, null, true)).toBe('2003 · Director');
    expect(partLine(null, null)).toBe('');
  });

  it("explains a missing list of other movies", () => {
    expect(otherMoviesNote('Sam', 'ok', 3)).toBeNull();
    expect(otherMoviesNote('Sam', 'ok', 0)).toContain('Every movie');
    expect(otherMoviesNote('Sam', 'failed', 0)).toContain('couldn’t be loaded');
    expect(otherMoviesNote('Sam', 'unknown', 0)).toBe('TMDB has no movies listed for Sam.');
    expect(otherMoviesNote('Sam', undefined, 0)).toContain('TMDB API key');
  });
});

describe('pictures and icons', () => {
  it('asks for a cached size at least as wide as needed', () => {
    expect(sizedImagePath('/api/images/1/poster', 232)).toBe('/api/images/1/poster?w=240');
    expect(sizedImagePath('/api/images/1/poster?v=2', 100)).toBe('/api/images/1/poster?v=2&w=160');
    expect(sizedImagePath('/x', 5000)).toBe('/x?w=1920');
  });

  it("uses a library's own icon, else its type's", () => {
    expect(libraryIconName('movie', 'trophy')).toBe('trophy');
    expect(libraryIconName('show', null)).toBe('tv');
    expect(libraryIconName('movie', 'rocket')).toBe('film');
  });

  it('numbers channels', () => {
    expect(channelNumber(7)).toBe('7');
    expect(channelNumber(7.1)).toBe('7.1');
    expect(channelNumber(null)).toBeNull();
  });
});
