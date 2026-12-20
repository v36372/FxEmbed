import { expect, test, vi } from 'vitest';
import { app } from '../src/worker';
import { botHeaders } from './helpers/data';

const { timeline, search } = vi.hoisted(() => ({
  timeline: vi.fn(),
  search: vi.fn(async () => ({ code: 404, results: [], cursor: { top: null, bottom: null } }))
}));

vi.mock('@fxembed/atmosphere/providers/twitter/userStatuses', async importOriginal => ({
  ...(await importOriginal<typeof import('@fxembed/atmosphere/providers/twitter/userStatuses')>()),
  profileStatusesAPI: timeline
}));
vi.mock('@fxembed/atmosphere/providers/twitter/search', async importOriginal => ({
  ...(await importOriginal<typeof import('@fxembed/atmosphere/providers/twitter/search')>()),
  searchAPI: search
}));

const profileSearchRequest = (q: string, feed = 'latest') => {
  const params = new URLSearchParams({ q, feed, cursor: 'older', count: '5' });
  return app.request(
    new Request('https://api.fxtwitter.com/2/search?' + params, { headers: botHeaders }),
    undefined,
    {}
  );
};

test('latest from: matches every term, excludes other authors and reposts, and retains cursors', async () => {
  const match = { author: { screen_name: 'NASA' }, text: 'Space Station' };
  timeline.mockResolvedValueOnce({
    code: 200,
    cursor: { top: null, bottom: 'next' },
    results: [
      match,
      { ...match, text: 'space' },
      { ...match, author: { screen_name: 'other' } },
      { ...match, reposted_by: { screen_name: 'NASA' } }
    ]
  });
  const result = await profileSearchRequest('from:NASA space STATION');
  expect(timeline).toHaveBeenCalledWith(
    { type: 'screenName', value: 'nasa' },
    5,
    'older',
    expect.anything(),
    false,
    undefined
  );
  expect(result.status).toBe(200);
  expect(result.headers.get('X-FxEmbed-Search-Source')).toBe('public-profile');
  expect(await result.json()).toMatchObject({ results: [match], cursor: { bottom: 'next' } });
});

test.each([
  ['space', 'latest'],
  ['from:NASA', 'top'],
  ['from:NASA filter:media', 'latest'],
  ['from:NASA OR space', 'latest']
])('never substitutes an author timeline or a false empty page for %s (%s)', async (q, feed) => {
  const result = await profileSearchRequest(q, feed);
  expect(result.status).toBe(503);
  expect(search).toHaveBeenCalledWith(q, feed, 5, 'older', expect.anything(), undefined);
});

test('missing profile data is unavailable, not an empty match', async () => {
  timeline.mockResolvedValueOnce({ code: 500, results: [] });
  expect((await profileSearchRequest('from:nasa')).status).toBe(503);
});
