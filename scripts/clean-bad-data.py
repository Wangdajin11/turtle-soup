import sqlite3, json, shutil, os, datetime

DB = r'D:/MakeMoney/web/海龟汤/soups/soups.db'
BACKUP = DB + '.bak-' + datetime.datetime.now().strftime('%Y%m%d%H%M%S')
shutil.copy2(DB, BACKUP)
print('备份 ->', BACKUP)

db = sqlite3.connect(DB)
c = db.cursor()

# 1. 删除占位与无法修复的坏数据（answer_key 已丢失/为 [object Object]）
bad_ids = [
    'demo',
    'soup-1792513026192-2vb2u4vi1',  # 最后的独奏：answer_key = [object Object]
    'soup-1792513145745-dqzpgd1cv',  # 第25秒的慈悲：answer_key = [object Object]
]
for sid in bad_ids:
    row = c.execute('select title from soups where id=?', (sid,)).fetchone()
    c.execute('delete from games where soup_id=?', (sid,))
    c.execute('delete from scores where soup_id=?', (sid,))
    c.execute('delete from medals where soup_id=?', (sid,))
    try:
        c.execute('delete from giveups where soup_id=?', (sid,))
    except sqlite3.OperationalError:
        pass  # giveups 表由应用启动时创建
    c.execute('delete from soups where id=?', (sid,))
    print('删除:', sid, row[0] if row else '(不存在)')

# 2. 修复 soup-001：补全被截断的谜底，并重写与其对应的提示
answer = (
    '门外其实是两个人。邻居被凶手从背后反绑双手、强行按在门前当挡箭牌，'
    '雨衣遮住了绳索，所以他垂在身侧的手是反的。凶手缩在邻居背后，用他的身体挡住自己，'
    '逼他敲门引诱李明开门。李明开门的一瞬间，从邻居肩后看到了另一双眼睛，'
    '才意识到这是挟持而不是访客，立刻关门反锁报警。至于“那栋楼根本没有这样的住户”，'
    '是因为李明慌乱中把楼层说错了，警察先查的是隔壁单元；而那位邻居是刚搬来三天的租客，'
    '物业登记还没更新。'
)
hints = [
    '门外站着的其实是两个人，而不是一个人。',
    '那双“倒着的手”是被反绑在身后的双手，雨衣正好遮住了绳子。',
    '敲门不是访客的礼貌，而是被胁迫者唯一能做的求救。',
    '凶手始终躲在前一个人的身体之后，所以李明第一眼只看到一个人。',
    '警察查不到住户，是因为楼层报错了，而那户人家刚搬来、登记还没更新。',
]
c.execute(
    'update soups set answer_key=?, hints=? where id=?',
    (answer, json.dumps(hints, ensure_ascii=False), 'soup-001'),
)
print('修复: soup-001，谜底', len(answer), '字，提示', len(hints), '条')

db.commit()

# 3. 校验结果
bad = c.execute(
    "select id, title, length(answer_key), substr(answer_key,1,30) from soups "
    "where answer_key like '%[object Object]%' or length(answer_key) < 80"
).fetchall()
print('剩余异常条目:', len(bad))
for b in bad:
    print('  -', b)
print('总数:', c.execute('select count(*) from soups').fetchone()[0])
db.close()
