-- 查詢紀錄（對應 lybot.py 的 reports.db）
CREATE TABLE IF NOT EXISTS reports (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  event_time TEXT,
  user TEXT,
  keyword TEXT,
  proposal_id TEXT,
  status TEXT
);

-- 立委名冊（每屆一列）與委員會清單的快取
CREATE TABLE IF NOT EXISTS snapshot (
  key TEXT PRIMARY KEY,
  json TEXT NOT NULL,
  updated INTEGER NOT NULL
);

-- 分頁按鈕的狀態
CREATE TABLE IF NOT EXISTS views (
  id TEXT PRIMARY KEY,
  payload TEXT NOT NULL,
  created INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS views_created ON views (created);
