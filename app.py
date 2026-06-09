from flask import Flask, render_template, request, jsonify
from scraper import TikTokScraper
from remixer import HookRemixer
from collections import Counter
from datetime import datetime
import json
import os

app = Flask(__name__)

DATA_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data')
DATA_FILE = os.path.join(DATA_DIR, 'cache.json')
CONFIG_FILE = os.path.join(DATA_DIR, 'config.json')


def _load(path, default):
    try:
        with open(path) as f:
            return json.load(f)
    except (FileNotFoundError, json.JSONDecodeError):
        return default


def _save(path, data):
    os.makedirs(DATA_DIR, exist_ok=True)
    with open(path, 'w') as f:
        json.dump(data, f, indent=2)


def load_config():
    return _load(CONFIG_FILE, {'apify_key': '', 'anthropic_key': '', 'usernames': [], 'hashtags': []})


def load_data():
    return _load(DATA_FILE, {'videos': [], 'last_refresh': None})


# ── Routes ────────────────────────────────────────────────────────────────────

@app.route('/')
def index():
    return render_template('index.html')


@app.route('/api/config', methods=['GET'])
def get_config():
    c = load_config()
    return jsonify({
        'apify_key_set': bool(c.get('apify_key')),
        'anthropic_key_set': bool(c.get('anthropic_key')),
        'usernames': c.get('usernames', []),
        'hashtags': c.get('hashtags', []),
    })


@app.route('/api/config', methods=['POST'])
def save_config():
    data = request.get_json(force=True) or {}
    c = load_config()

    if data.get('apify_key'):
        c['apify_key'] = data['apify_key'].strip()
    if data.get('anthropic_key'):
        c['anthropic_key'] = data['anthropic_key'].strip()
    if 'usernames' in data:
        c['usernames'] = [u.strip().lstrip('@') for u in data['usernames'] if isinstance(u, str) and u.strip()]
    if 'hashtags' in data:
        c['hashtags'] = [h.strip().lstrip('#') for h in data['hashtags'] if isinstance(h, str) and h.strip()]

    _save(CONFIG_FILE, c)
    return jsonify({'success': True})


@app.route('/api/refresh', methods=['POST'])
def refresh():
    c = load_config()
    if not c.get('apify_key'):
        return jsonify({'error': 'No Apify API key — open settings to add one'}), 400
    if not c.get('usernames') and not c.get('hashtags'):
        return jsonify({'error': 'No creators or hashtags configured — add some in settings'}), 400

    scraper = TikTokScraper(c['apify_key'])
    try:
        videos = scraper.fetch(c.get('usernames', []), c.get('hashtags', []))
        _save(DATA_FILE, {'videos': videos, 'last_refresh': datetime.utcnow().isoformat()})
        return jsonify({'success': True, 'count': len(videos)})
    except ValueError as e:
        return jsonify({'error': str(e)}), 400
    except Exception as e:
        return jsonify({'error': f'Scrape failed: {e}'}), 500


@app.route('/api/videos')
def get_videos():
    return jsonify(load_data())


@app.route('/api/sounds')
def get_sounds():
    videos = load_data().get('videos', [])
    counts = Counter(v['sound_name'] for v in videos if v.get('sound_name'))
    return jsonify([{'name': n, 'count': c} for n, c in counts.most_common(20)])


@app.route('/api/remix', methods=['POST'])
def remix():
    c = load_config()
    if not c.get('anthropic_key'):
        return jsonify({'error': 'No Anthropic API key — open settings to add one'}), 400

    hook = (request.get_json(force=True) or {}).get('hook', '').strip()
    if not hook:
        return jsonify({'error': 'No hook text provided'}), 400

    try:
        remixes = HookRemixer(c['anthropic_key']).remix(hook)
        return jsonify({'remixes': remixes})
    except Exception as e:
        return jsonify({'error': f'Remix failed: {e}'}), 500


if __name__ == '__main__':
    app.run(debug=True, port=5000, threaded=True)
