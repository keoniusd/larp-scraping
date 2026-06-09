import requests
from datetime import datetime, timezone


ACTOR_ID = 'clockworks~tiktok-scraper'
BASE_URL = 'https://api.apify.com/v2'


class TikTokScraper:
    def __init__(self, api_key: str):
        self.api_key = api_key
        self.session = requests.Session()

    def fetch(self, usernames: list, hashtags: list) -> list:
        actor_input = {
            'profiles': usernames or [],
            'hashtags': hashtags or [],
            'resultsPerPage': 30,
            'maxProfilesPerQuery': 20,
            'shouldDownloadVideos': False,
            'shouldDownloadCovers': False,
            'shouldDownloadSubtitles': False,
            'shouldDownloadSlideshowImages': False,
        }

        url = f'{BASE_URL}/acts/{ACTOR_ID}/run-sync-get-dataset-items'
        params = {'token': self.api_key, 'timeout': 300, 'memory': 1024}

        resp = self.session.post(
            url, json=actor_input, params=params,
            headers={'Content-Type': 'application/json'},
            timeout=360,
        )

        if resp.status_code == 401:
            raise ValueError('Invalid Apify API key')
        if resp.status_code == 404:
            raise ValueError('Apify actor not found — check that clockworks/tiktok-scraper is available')
        resp.raise_for_status()

        items = resp.json()
        if not isinstance(items, list):
            raise ValueError(f'Unexpected Apify response: {str(items)[:200]}')

        return self._process(items)

    def _extract_hook(self, text: str) -> str:
        if not text:
            return ''
        first_line = text.split('\n')[0].strip()
        words = first_line.split()
        while words and words[-1].startswith('#'):
            words.pop()
        hook = ' '.join(words).strip()
        if len(hook) > 130:
            hook = hook[:130].rsplit(' ', 1)[0] + '…'
        return hook or first_line[:130]

    def _process(self, items: list) -> list:
        now = datetime.now(timezone.utc).timestamp()
        videos = []

        for item in items:
            if not isinstance(item, dict):
                continue

            create_time = item.get('createTime') or 0
            play_count = int(item.get('playCount') or 0)

            hours_live = max((now - create_time) / 3600, 0.25) if create_time else 24.0
            velocity = round(play_count / hours_live, 1) if hours_live > 0 else 0.0

            text = item.get('text') or ''
            hook = self._extract_hook(text)

            music = item.get('musicMeta') or {}
            sound_name = music.get('musicName') or ''
            sound_author = music.get('musicAuthorName') or ''
            sound = f'{sound_name} — {sound_author}' if sound_name and sound_author else sound_name

            author = item.get('authorMeta') or {}
            username = author.get('name') or author.get('nickName') or 'unknown'

            videos.append({
                'id': str(item.get('id') or ''),
                'hook': hook,
                'caption': text,
                'sound': sound,
                'sound_name': sound_name,
                'sound_author': sound_author,
                'views': play_count,
                'likes': int(item.get('diggCount') or 0),
                'comments': int(item.get('commentCount') or 0),
                'shares': int(item.get('shareCount') or 0),
                'velocity': velocity,
                'hours_live': round(hours_live, 1),
                'create_time': create_time,
                'username': username,
                'url': item.get('webVideoUrl') or '',
                'in_24h': hours_live <= 24,
            })

        videos.sort(key=lambda v: v['velocity'], reverse=True)
        return videos
