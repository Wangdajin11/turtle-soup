import json
import os
import sqlite3

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DB = os.environ.get('DB_PATH') or os.path.join(BASE, 'soups.db')
OUT = os.path.join(BASE, 'lib', 'seed-soups.json')

db = sqlite3.connect(DB)
db.row_factory = sqlite3.Row
rows = db.execute(
    'select id,title,soup_face,answer_key,created_by,tags,difficulty,hints,key_points,dm_mode '
    'from soups order by id'
).fetchall()


def parse(raw, fallback):
    try:
        value = json.loads(raw or '[]')
        return value if isinstance(value, list) else fallback
    except Exception:
        return fallback


seeds = []
for r in rows:
    seeds.append({
        'id': r['id'],
        'title': r['title'],
        'soup_face': r['soup_face'],
        'answer_key': r['answer_key'],
        'created_by': r['created_by'] or 'seed',
        'tags': parse(r['tags'], []),
        'difficulty': r['difficulty'] or 1,
        'hints': parse(r['hints'], []),
        'key_points': parse(r['key_points'], []),
        'dm_mode': 'local' if r['dm_mode'] == 'local' else 'ai',
    })

with open(OUT, 'w', encoding='utf-8') as f:
    json.dump(seeds, f, ensure_ascii=False, indent=2)

print(f'导出 {len(seeds)} 条种子（含 key_points / dm_mode）-> {OUT}')
db.close()
