'use strict';

// MacCMS ("采集") JSON providers used by /api/vod/resolve.
// Each entry is an AppleCMS-compatible `api.php/provide/vod/` endpoint; the resolver searches them
// by title and reads the m3u8 play groups. priority is the tie-break order between sources that
// match equally well (lower = preferred). Override at runtime with the VOD_SOURCES env var.
module.exports = [
  { id: 'baidu',   name: 'Baidu',   priority: 1, api: 'https://api.apibdzy.com/api.php/provide/vod/' },
  { id: 'ffzy',    name: 'Feifan',  priority: 2, api: 'https://cj.ffzyapi.com/api.php/provide/vod/' },
  { id: 'lzzy',    name: 'Liangzi', priority: 3, api: 'https://cj.lziapi.com/api.php/provide/vod/' },
  { id: 'modu',    name: 'Modu',    priority: 4, api: 'https://www.mdzyapi.com/api.php/provide/vod/' },
  { id: 'jinying', name: 'Jinying', priority: 5, api: 'https://jyzyapi.com/api.php/provide/vod/' },
  { id: 'hongniu', name: 'Hongniu', priority: 6, api: 'https://www.hongniuzy2.com/api.php/provide/vod/' },
  { id: 'dashi',   name: 'Dashi',   priority: 7, api: 'https://jszyapi.com/api.php/provide/vod/' },
  { id: 'guangsu', name: 'Guangsu', priority: 8, api: 'https://api.guangsuapi.com/api.php/provide/vod/' },
  { id: 'bfzy',    name: 'Baofeng', priority: 9, api: 'https://bfzyapi.com/api.php/provide/vod/' },
  { id: 'zuida',   name: 'Zuida',   priority: 10, api: 'https://api.zuidapi.com/api.php/provide/vod/' },
];
