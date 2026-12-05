// ==UserScript==
// @name           豆瓣电影增强助手 2.0（精简版）
// @namespace      https://github.com/acesaint/douban-movie-enhancer-lite
// @version        2.0.3
// @description    豆瓣影片页显示 MDBList 评分、Jellyfin 媒体库命中、国外 PT 与字幕搜索。仅四条任务链，原生 DOM。
// @author         gawain（原作）/ acesaint（精简重构）
// @license        Zlib/Libpng License
// @homepageURL    https://github.com/acesaint/douban-movie-enhancer-lite
// @supportURL     https://github.com/acesaint/douban-movie-enhancer-lite/issues
// @downloadURL    https://raw.githubusercontent.com/acesaint/douban-movie-enhancer-lite/main/douban-movie-enhancer-lite.user.js
// @updateURL      https://raw.githubusercontent.com/acesaint/douban-movie-enhancer-lite/main/douban-movie-enhancer-lite.user.js
// @match          https://movie.douban.com/subject/*
// @grant          GM_xmlhttpRequest
// @grant          GM_addStyle
// @grant          GM_setValue
// @grant          GM_getValue
// @grant          GM_registerMenuCommand
// @connect        *
// @run-at         document-end
// ==/UserScript==
/* 四链 + 设置；评分/媒体/PT 加载即跑，字幕点击或 auto。*/
(() => {
'use strict';
const LOG='[DME2]', STORAGE_KEY='dme_config_v1', MIGRATED_KEY='dme_migrated_v1', SCHEMA_VERSION=1, T0=Date.now();
const log=(...a)=>{try{console.debug(LOG,...a);}catch(e){}};
const getValue=(k,fb)=>{try{return typeof GM_getValue==='function'?GM_getValue(k,fb):fb;}catch(e){return fb;}};
const setValue=(k,v)=>{try{if(typeof GM_setValue==='function')GM_setValue(k,v);}catch(e){}};
const safeUrl=(raw)=>{try{const u=new URL(String(raw),typeof location!=='undefined'?location.href:'http://localhost/');['apikey','api_key','token'].forEach(p=>u.searchParams.delete(p));return u.toString();}catch(e){return String(raw).replace(/([?&](?:apikey|api_key|token)=)[^&]*/gi,'$1***');}};
/* CONFIG */
const PT_SITES=[
{id:'PTP',url:'https://passthepopcorn.me/torrents.php?searchstr={imdb}',selector:'#torrent-table tr.group_torrent'},
{id:'HDB',url:'https://hdbits.org/browse.php?&imdb={imdb}',selector:'table#torrent-list > tbody > tr:has(a[href*=\'details.php\'])'},
{id:'BTN',url:'https://broadcasthe.net/torrents.php?action=advanced&imdb={imdb}',selector:'#torrent_table tr.group_torrent, #torrent_table tr.torrent'},
{id:'CG',url:'http://cinemageddon.net/browse.php?search={imdb}&proj=0&descr=1',selector:'table.torrent_table tr, table.torrents tr'},
{id:'BLU',url:'https://blutopia.cc/torrents?imdbid={imdbno}&perPage=25&imdbId={imdbno}&view=group',selector:'h3.torrent-search--grouped__name a[href*=\'/torrents/\'], td.torrent-search--grouped__size'},
{id:'SC',url:'https://secret-cinema.pw/torrents.php?action=advanced&searchsubmit=1&filter_cat=1&cataloguenumber={imdb}',selector:'div.torrent_card_container div.torrent_info div.torrent_container > div'},
{id:'KG',url:'https://karagarga.in/browse.php?search={imdb}&search_type=imdb',selector:'table#browse tr, table.torrents tr'},
{id:'Tik',url:'https://cinematik.net/torrents?imdbId={imdb}#page/1',selector:'td.torrent-search--list__buttons a[href*=\'/torrents/download/\'], td.torrent-search--list__buttons button'},
{id:'AVZ',url:'https://avistaz.to/torrents?in=1&search={name}',selector:'.torrent-listings tr, table.table tbody tr, article.torrent'},
{id:'BHD',url:'https://beyond-hd.me/torrents?imdb={imdb}&doSearch=Search',selector:'tr[id^=\'torrentposter\'] > td:nth-child(3)'},
{id:'FileList',url:'https://filelist.io/browse.php?searchin=3&search={imdb}',selector:'div.torrentrow'},
{id:'IPT',url:'https://iptorrents.com/t?qf=all&q={imdb}',selector:'#torrents tr:has(a[href*=\'details.php?id=\']), #torrents tr:has(a[href*=\'/t/\'])'}
];
const SUB_SITES=[
{id:'SubHD',url:'https://subhd.tv/search/{name}',selector:'a[href*=\'/a/\'], a[href*=\'/d/\'], .search-result a[href]',needsImdb:false},
{id:'R3Sub',url:'https://r3sub.com/search.php?s={imdb}',selector:'div.movie',needsImdb:true},
{id:'Zimuku',url:'https://zimuku.org/search?q={name}',selector:'div.box.clearfix',needsImdb:false},
{id:'OpenSub',url:'https://www.opensubtitles.org/zh/search/sublanguageid-chi,zht,zhe,eng/imdbid-{imdb}',selector:'#search_results tr.change',needsImdb:true}
];
const DEFAULT_CONFIG={
version:SCHEMA_VERSION,
ratings:{mdblistApiKey:'',deadlineMs:6000,show:{imdb:true,rt:true,mtc:true,letterboxd:true}},
media:{jellyfin:{enabled:false,base_url:'',api_key:''}},
pt:{enabled:['PTP','HDB','BLU','BHD','AVZ'],concurrency:8,timeoutMs:7000},
subs:{enabled:['SubHD','R3Sub','Zimuku','OpenSub'],auto:false,concurrency:4,timeoutMs:6000}
};
const clampInt=(v,min,max,fb)=>{const n=Number.parseInt(v,10);return Number.isFinite(n)?Math.min(max,Math.max(min,n)):fb;};
const clone=(o)=>JSON.parse(JSON.stringify(o));
const deepMerge=(b,p)=>{const o=clone(b);if(!p||typeof p!=='object')return o;Object.keys(p).forEach(k=>{const v=p[k];if(v&&typeof v==='object'&&!Array.isArray(v)&&o[k]&&typeof o[k]==='object'&&!Array.isArray(o[k]))o[k]=deepMerge(o[k],v);else if(v!==undefined)o[k]=clone(v);});return o;};
const CONFIG=(()=>{
let current=null;
const normalize=(raw)=>{
const o=clone(DEFAULT_CONFIG);if(!raw||typeof raw!=='object')return o;
if(raw.ratings){o.ratings.mdblistApiKey=String(raw.ratings.mdblistApiKey||'').trim();o.ratings.deadlineMs=clampInt(raw.ratings.deadlineMs,1000,30000,o.ratings.deadlineMs);if(raw.ratings.show)['imdb','rt','mtc','letterboxd'].forEach(k=>{if(typeof raw.ratings.show[k]==='boolean')o.ratings.show[k]=raw.ratings.show[k];});}
if(raw.media&&raw.media.jellyfin&&typeof raw.media.jellyfin==='object'){const s=raw.media.jellyfin;o.media.jellyfin={enabled:!!s.enabled,base_url:String(s.base_url||'').trim().replace(/\/+$/,''),api_key:String(s.api_key||'').trim()};}
if(raw.pt){const ids=PT_SITES.map(s=>s.id);o.pt.enabled=Array.isArray(raw.pt.enabled)?[...new Set(raw.pt.enabled.filter(i=>ids.includes(i)))]:o.pt.enabled;o.pt.concurrency=clampInt(raw.pt.concurrency,1,12,o.pt.concurrency);o.pt.timeoutMs=clampInt(raw.pt.timeoutMs,1000,20000,o.pt.timeoutMs);}
if(raw.subs){const ids=SUB_SITES.map(s=>s.id);o.subs.enabled=Array.isArray(raw.subs.enabled)?[...new Set(raw.subs.enabled.filter(i=>ids.includes(i)))]:o.subs.enabled;o.subs.auto=!!raw.subs.auto;o.subs.concurrency=clampInt(raw.subs.concurrency,1,8,o.subs.concurrency);o.subs.timeoutMs=clampInt(raw.subs.timeoutMs,1000,20000,o.subs.timeoutMs);}
o.version=SCHEMA_VERSION;return o;
};
// 只继承 MDBList Key + 媒体库 enabled/base_url/api_key，旧版其它 Key 与选择器一概不继承。
const migrateLegacy=()=>{
if(getValue(MIGRATED_KEY))return null;
const next=clone(DEFAULT_CONFIG);
try{const r=JSON.parse(getValue('drdm_rating_config','{}'))||{};next.ratings.mdblistApiKey=String(r.mdblist_api_key||'').trim();}catch(e){}
try{const m=JSON.parse(getValue('drdm_media_server_config','{}'))||{},s=m.jellyfin||{};next.media.jellyfin={enabled:!!s.enabled,base_url:String(s.base_url||'').trim(),api_key:String(s.api_key||'').trim()};}catch(e){}
setValue(MIGRATED_KEY,'1');log('legacy config imported',{hasMdbKey:!!next.ratings.mdblistApiKey,mediaServers:Object.keys(next.media).filter(k=>next.media[k].enabled)});return next;
};
const load=()=>{if(current)return current;let raw=null;try{raw=JSON.parse(getValue(STORAGE_KEY,'')||'null');}catch(e){}if(!raw)raw=migrateLegacy();current=normalize(raw);setValue(STORAGE_KEY,JSON.stringify(current));return current;};
const get=()=>current||load();
const save=(patch)=>{current=normalize(deepMerge(get(),patch));setValue(STORAGE_KEY,JSON.stringify(current));return current;};
return{load,get,save,exportText:()=>JSON.stringify(get(),null,2),importText:(t)=>{current=normalize(JSON.parse(String(t)));setValue(STORAGE_KEY,JSON.stringify(current));return current;}};
})();
/* CORE */
const CORE=(()=>{
const TTL={rating:86400000,hit:604800000,negative:600000},cache=new Map(),inflight=new Map(),active=new Set();
const counter={requests:0,cacheHits:0,dedupHits:0,hosts:{}};
const classify=(res,opts)=>{
const status=Number(res.status||0);
if(status===401)return'login';if(status===403||status===429)return'blocked';if(status>=500)return'error';if(!status)return'error';
const final=String(res.finalUrl||res.responseURL||opts.url||'').toLowerCase();
if(/\/login|\/signin|\/passport|user\/login|auth\/login/.test(final))return'login';
const body=String(res.responseText||'').slice(0,20000).toLowerCase();
if(/captcha|验证码|cf-challenge|checking your browser|just a moment|attention required|access denied/.test(body))return'blocked';
return'ok';
};
const request=(opts)=>{
const xreq=typeof GM_xmlhttpRequest==='function'?GM_xmlhttpRequest:(typeof GM!=='undefined'&&typeof GM.xmlHttpRequest==='function'?GM.xmlHttpRequest.bind(GM):null);
if(!xreq)return Promise.resolve({state:'error',data:null,status:0,error:'GM_xmlhttpRequest unavailable'});
const url=String(opts.url||''),method=String(opts.method||'GET').toUpperCase(),key=`${method}|${url}|${opts.data==null?'':String(opts.data)}`;
if(inflight.has(key)){counter.dedupHits++;return inflight.get(key).promise;}
const remain=Number(opts.deadline)?Number(opts.deadline)-Date.now():Infinity;
if(remain<=0)return Promise.resolve({state:'timeout',data:null,status:0,url});
const timeout=Math.max(1,Math.min(Number(opts.timeout)||6000,Number.isFinite(remain)?remain:6000));
const entry={promise:null,abort:()=>{}};inflight.set(key,entry);
entry.promise=new Promise(resolve=>{
 let settled=false;
 const done=(state,extra)=>{if(settled)return;settled=true;inflight.delete(key);active.delete(entry);resolve(Object.assign({state,data:null,status:0,url},extra||{}));};
 try{
  const handle=xreq({method,url,headers:opts.headers||{},data:opts.data,timeout,responseType:'text',
   onload(res){const state=classify(res,opts);let data=res.responseText;if(state==='ok'&&opts.json){try{data=JSON.parse(res.responseText);}catch(e){done('error',{error:'invalid JSON',status:res.status});return;}}done(state,{data,status:res.status,url:res.finalUrl||res.responseURL||url,responseHeaders:res.responseHeaders||''});},
   onerror(e){done('error',{error:String((e&&e.error)||e||'network error')});},ontimeout(){done('timeout',{error:'timeout'});},onabort(){done('abort',{error:'aborted'});}
  });
  entry.abort=()=>{try{if(handle&&typeof handle.abort==='function')handle.abort();}catch(e){}};active.add(entry);
 }catch(e){done('error',{error:String(e)});}
});
counter.requests++;try{const h=new URL(url).host;counter.hosts[h]=(counter.hosts[h]||0)+1;}catch(e){}log('request',method,safeUrl(url));return entry.promise;
};
const cacheKey=(scope,key)=>`${SCHEMA_VERSION}|${scope}|${key}`;
const cacheGet=(scope,key)=>{const k=cacheKey(scope,key),rec=cache.get(k);if(!rec)return null;if(Date.now()>rec.expires){cache.delete(k);return null;}counter.cacheHits++;return{state:'ok',data:rec.value,status:rec.status,fromCache:true};};
const cacheSet=(scope,key,value,ttl,status)=>cache.set(cacheKey(scope,key),{value,status:status||200,expires:Date.now()+(Number(ttl)||TTL.hit)});
const cachedRequest=async(opts,scope,key,ttl)=>{const hit=cacheGet(scope,key);if(hit)return hit;const res=await request(opts);if(res.state==='ok'){const empty=typeof opts.isEmpty==='function'&&opts.isEmpty(res.data);cacheSet(scope,key,res.data,empty?(opts.negativeTtl||TTL.negative):(Number(ttl)||TTL.hit),res.status);}return res;};
const mapLimit=async(items,limit,worker)=>{const list=Array.isArray(items)?items:[],out=new Array(list.length);let cursor=0;const size=Math.max(1,Math.min(Number(limit)||4,list.length||1));await Promise.all(Array.from({length:size},async()=>{while(true){const i=cursor++;if(i>=list.length)break;try{out[i]=await worker(list[i],i);}catch(e){out[i]={state:'error',error:String(e)};}}}));return out;};
const abortAll=()=>[...active].forEach(e=>e.abort());
return{TTL,request,cachedRequest,cacheGet,cacheSet,mapLimit,abortAll,classify,safeUrl,stats:()=>({...counter,cacheSize:cache.size,inflight:inflight.size})};
})();
/* IDENTITY：h1 切中英段再剥季标；纯日文沿用页标题首词法。 */
const IDENTITY=(()=>{
const txt=n=>String((n&&n.textContent)||'').trim();
const CN={'零':0,'一':1,'二':2,'两':2,'三':3,'四':4,'五':5,'六':6,'七':7,'八':8,'九':9};
const cn2num=(s)=>{const t=String(s||'').replace(/\s/g,'');if(/^\d+$/.test(t))return Number(t);if(t==='十')return 10;if(t.length===1)return CN[t]||0;if(t[0]==='十')return 10+(CN[t[1]]||0);const a=t.indexOf('十');return a>0?(CN[t[0]]||0)*10+(CN[t[a+1]]||0):0;};
const strip=(s)=>String(s||'').replace(/第\s*[一二三四五六七八九十百零\d]+\s*季/g,' ').replace(/season\s*\d+/gi,' ').replace(/\bS\d{1,2}\b/gi,' ').replace(/\s{2,}/g,' ').trim();
const parse=(d)=>{
if(!d||typeof d.querySelector!=='function')return null;
const idMatch=((typeof location!=='undefined'&&location.pathname)||'').match(/\/subject\/(\d+)/);
if(!idMatch)return null;
const titleNode=d.querySelector('#content > h1 > span[property="v:itemreviewed"]')||d.querySelector('h1 span[property="v:itemreviewed"]');
const yearNode=d.querySelector('#content > h1 > span.year')||d.querySelector('h1 span.year');
const infoText=txt(d.querySelector('#info')),docTitle=String(d.title||'').replace(/\(豆瓣\)/,'').trim();
const label=txt(titleNode)||docTitle;
let zhFull='',laFull='';
if(/[A-Za-z]/.test(label)){const i=label.search(/[A-Za-z]/);zhFull=label.slice(0,i).trim();laFull=label.slice(i).trim();}
else if(/[\u3040-\u30ff\uac00-\ud7af]/.test(label)){const t=docTitle.split(/\s+/)[0]||'';zhFull=t;laFull=label.replace(t,'').trim();}
else zhFull=label.trim();
const sm=(label.match(/第\s*([一二三四五六七八九十百零\d]+)\s*季/)||label.match(/season\s*(\d+)/i)||label.match(/\bS(\d{1,2})\b/i)||[])[1]||'';
const season=sm?cn2num(sm):0;
const aka=(((infoText.match(/(?:又名|原名):\s*([^\n]+)/)||[])[1]||'').split(/IMDb:|imdb:/)[0]).split('/').map(t=>t.trim()).filter(Boolean);
const titleZh=strip(zhFull)||zhFull||label;
return{doubanId:idMatch[1],imdbId:((infoText.match(/IMDb:\s*(tt\d+)/i)||[])[1]||''),titleZh,titleLatin:strip(laFull)||titleZh,titleZhFull:zhFull||titleZh,titleLatinFull:laFull,aka,season,isSeason:!!(season||/季数/.test(infoText)),year:(txt(yearNode).match(/\d{4}/)||[''])[0],mediaType:/集数|季数/.test(infoText)?'show':'movie',label};
};
return{parse,cn2num,strip};
})();
/* ENTITY：季页 IMDb 可能是单集，也可能就是整剧 ID。 */
const ENTITY=(()=>{
const H={'content-type':'application/json','accept':'application/json','origin':'https://www.imdb.com','x-imdb-client-name':'imdb-web-next-localized'};
const F='id titleText{text} releaseYear{year} ratingsSummary{aggregateRating voteCount}';
const Q=`query($id: ID!){title(id:$id){titleType{id} ${F} series{series{${F}}}}}`;
const self=(film)=>({id:film.imdbId||'',title:film.titleLatin||film.titleZh||'',year:film.year||'',kind:film.mediaType||'movie',season:!!film.isSeason,scope:''});
const at=(x)=>{const rs=(x&&x.ratingsSummary)||{};return{id:x.id,title:(x.titleText&&x.titleText.text)||'',year:(x.releaseYear&&x.releaseYear.year)||'',kind:'show',scope:'series',fetched:1,rating:Number(rs.aggregateRating)||null,votes:Number(rs.voteCount)||0};};
const resolve=async(film,cfg)=>{
const base=self(film);
if(!film.imdbId||film.mediaType!=='show')return base;
const res=await CORE.cachedRequest({method:'POST',url:'https://api.graphql.imdb.com/',headers:H,data:JSON.stringify({query:Q,variables:{id:film.imdbId}}),json:true,timeout:6000,deadline:Date.now()+((cfg&&cfg.ratings&&cfg.ratings.deadlineMs)||8000)},'entity',`ent2|${film.imdbId}`,CORE.TTL.hit);
const t=res.state==='ok'&&res.data&&res.data.data&&res.data.data.title;if(!t)return base;
/* 页面 ID 本身不是单集 → 它自己就是整剧，本次响应已带评分 */
const kind=t.titleType&&t.titleType.id;
if(kind&&kind!=='tvEpisode')return Object.assign({},base,at(t));
const s=t.series&&t.series.series;
if(!s||!s.id)return base;
return Object.assign(at(s),{season:base.season});
};
return{resolve,self};
})();
/* UI */
const UI=(()=>{
const D=typeof document!=='undefined'?document:null;
const RATING_KEYS=['imdb','rt','mtc','letterboxd'],RATING_LABELS={imdb:'IMDb',rt:'烂番茄',mtc:'MTC',letterboxd:'Letterboxd'};
const MARKERS={pending:'待检测',loading:'检测中',ok:'',found:'',none:'无',noimdb:'缺 IMDb',login:'需登录',unauthorized:'Key 无效',blocked:'受限',error:'错误',timeout:'超时',abort:'已取消'};
const CSS=`#dme2-root{font:12px/1.6 Arial,"PingFang SC",sans-serif;color:#333}.dme2-band{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));margin:10px 0 14px;border:1px solid #e8e8e8;border-radius:8px;background:#fff;overflow:hidden}.dme2-cell{display:block;padding:10px 12px;border-left:1px solid #f0f0f0;cursor:pointer;text-decoration:none;color:inherit}.dme2-cell:first-child{border-left:0}.dme2-cell:hover{background:#fafafa}.dme2-cell .k{display:block;font-size:11px;color:#999;letter-spacing:.04em}.dme2-cell .v{display:block;font-size:22px;font-weight:600;line-height:1.25;color:#1a1a1a;font-variant-numeric:tabular-nums}.dme2-cell .s{display:block;font-size:11px;color:#999}.dme2-cell.is-empty .v{color:#bbb}.dme2-stack{border:1px solid #e8e8e8;border-radius:8px;background:#fff;overflow:hidden;margin-bottom:10px}.dme2-panel+.dme2-panel{border-top:1px solid #f0f0f0}.dme2-head{display:flex;align-items:center;gap:8px;padding:9px 12px}.dme2-head:before{content:"";width:3px;height:13px;border-radius:1px;background:#3377aa;flex:none}.dme2-title{font-size:13px;font-weight:600;color:#333}.dme2-progress{margin-left:auto;font-size:11px;color:#999}.dme2-body{display:flex;flex-wrap:wrap;gap:6px;padding:0 12px 10px}.dme2-panel[data-panel=subs] .dme2-body{display:none}.dme2-panel[data-panel=subs][data-open="1"] .dme2-body{display:flex}.dme2-chip{display:inline-flex;align-items:center;gap:5px;padding:3px 8px;border:1px solid #e8e8e8;border-left:2px solid #ccc;border-radius:6px;background:#fafafa;color:#777;font-size:12px;white-space:nowrap;line-height:1.5}.dme2-chip[data-href]{cursor:pointer}.dme2-chip b{font-weight:600}.dme2-chip[data-state=found],.dme2-chip[data-state=ok]{border-color:#cfe8c8;border-left-color:#5aa04a;background:#f6fbf4;color:#3d7a33}.dme2-chip[data-state=login],.dme2-chip[data-state=blocked],.dme2-chip[data-state=unauthorized]{border-color:#f0e0b8;border-left-color:#c99a2e;background:#fffbf0;color:#8a6a1c}.dme2-chip[data-state=error],.dme2-chip[data-state=timeout],.dme2-chip[data-state=none],.dme2-chip[data-state=noimdb],.dme2-chip[data-state=pending]{border-left-color:#d5d5d5;background:#fafafa;color:#999}.dme2-detect{border:1px solid #3377aa;background:#fff;color:#3377aa;border-radius:10px;cursor:pointer;font-size:11px;padding:1px 8px}.dme2-tools{padding:0 0 6px;font-size:12px}.dme2-tools a{color:#3377aa;cursor:pointer;margin-left:4px}.dme2-mask{position:fixed;inset:0;z-index:99999;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.35)}.dme2-dlg{width:560px;max-width:94vw;overflow:auto;border-radius:8px;background:#fff;color:#333;box-shadow:0 6px 24px rgba(0,0,0,.22)}.dme2-dlg h3{display:flex;align-items:center;margin:0;padding:10px 12px;font-size:13px;border-bottom:1px solid #eee}.dme2-dlg h3 button{margin-left:auto;border:0;background:none;color:#999;cursor:pointer}.dme2-tabs{display:flex;gap:2px;padding:8px 12px 0;border-bottom:1px solid #eee}.dme2-tab{padding:4px 10px;border:1px solid transparent;border-radius:4px 4px 0 0;background:none;color:#666;cursor:pointer}.dme2-tab[data-active="1"]{border-color:#dbe6f0;background:#f4f7fb;color:#3377aa;font-weight:700}.dme2-pane{display:none;padding:10px 12px}.dme2-pane[data-active="1"]{display:block}.dme2-f{display:flex;align-items:center;gap:8px;margin:6px 0}.dme2-f>label{min-width:104px;color:#666}.dme2-f input[type=text],.dme2-f input[type=password],.dme2-f input[type=number]{flex:1;min-width:0;padding:3px 6px;border:1px solid #ddd;border-radius:4px}.dme2-grid{display:flex;flex-wrap:wrap;gap:4px 12px;margin:6px 0}.dme2-grid label{display:flex;align-items:center;gap:4px;color:#555}.dme2-foot{display:flex;align-items:center;gap:8px;padding:10px 12px;border-top:1px solid #eee}.dme2-msg{margin-left:auto;color:#35702a}.dme2-btn{padding:4px 10px;border:1px solid #d5d5d5;border-radius:4px;background:#fafafa;cursor:pointer}.dme2-btn[data-primary]{border-color:#3377aa;background:#3377aa;color:#fff}.dme2-area{display:none;box-sizing:border-box;width:100%;height:120px;padding:6px;border:1px solid #ddd;font:11px/1.5 Menlo,monospace}}`;
let root=null,refs=null,subDetectButton=null,settingsLink=null,settingsCb=null,subCbs=[];
const el=(tag,cls,text)=>{const n=D.createElement(tag);if(cls)n.setAttribute('class',cls);if(text!=null)n.textContent=String(text);return n;};
const appendAll=(p,...kids)=>kids.forEach(k=>p.appendChild(k));
const walk=(n,fn)=>{if(!n||!n.children)return;fn(n);[...n.children].forEach(c=>walk(c,fn));};
const findAttr=(n,attr,value)=>{let hit=null;walk(n,x=>{if(!hit&&typeof x.getAttribute==='function'&&x.getAttribute(attr)===value)hit=x;});return hit;};
const injectCss=()=>{try{if(typeof GM_addStyle==='function'){GM_addStyle(CSS);return;}}catch(e){}const s=D.createElement('style');s.textContent=CSS;const h=D.head||D.documentElement||D.body;if(h)h.appendChild(s);};
const mkPanel=(key,title)=>{const section=el('section','dme2-panel');section.setAttribute('data-panel',key);const head=el('div','dme2-head'),label=el('span','dme2-title',title),progress=el('span','dme2-progress',''),body=el('div','dme2-body');appendAll(head,label,progress);appendAll(section,head,body);return{section,head,body,progress};};
const findBody=(key)=>refs?refs[key].body:null;
const mount=()=>{
if(!D||root)return refs;injectCss();root=el('div');root.id='dme2-root';
const band=el('div','dme2-band');band.id='dme2-rating-band';
const h1=D.querySelector('#content > h1')||D.querySelector('h1');
if(h1&&h1.parentNode)h1.parentNode.insertBefore(band,h1.nextSibling);else root.appendChild(band);
const media=mkPanel('media','媒体库'),pt=mkPanel('pt','国外 PT'),subs=mkPanel('subs','字幕');
subDetectButton=el('button','dme2-detect','检测字幕');
subDetectButton.addEventListener('click',()=>{subs.section.setAttribute('data-open','1');subCbs.forEach(fn=>{try{fn();}catch(e){}});});
subs.head.appendChild(subDetectButton);
const stack=el('div','dme2-stack');appendAll(stack,media.section,pt.section,subs.section);
const tools=el('div','dme2-tools');settingsLink=el('a','','⚙ 设置');settingsLink.setAttribute('data-act','settings');settingsLink.addEventListener('click',()=>{if(typeof settingsCb==='function')settingsCb();});tools.appendChild(settingsLink);
appendAll(root,stack,tools);
const aside=D.querySelector('.aside')||D.body;
if(aside){if(aside.firstElementChild)aside.insertBefore(root,aside.firstElementChild);else aside.appendChild(root);}
refs={band,media,pt,subs};return refs;
};
const addChip=(key,id,label,title)=>{const body=findBody(key);if(!body||findAttr(body,'data-id',id))return null;const c=el('span','dme2-chip',label);c.setAttribute('data-id',id);c.setAttribute('data-label',label);c.setAttribute('data-state','pending');c.setAttribute('title',title||'待检测');body.appendChild(c);return c;};
const patch=(key,id,hit)=>{
const body=findBody(key),chip=body&&findAttr(body,'data-id',id);if(!chip)return false;
const state=(hit&&hit.state)||(hit&&typeof hit.found==='boolean'?(hit.found?'found':'none'):'pending');
const label=(hit&&(hit.label||hit.site))||chip.getAttribute('data-label')||chip.textContent||id;
chip.setAttribute('data-label',label);chip.setAttribute('data-state',state);
chip.textContent='';chip.appendChild(el('span','',label));
const count=hit&&Number(hit.count)>0?String(hit.count):'';
if(count){chip.appendChild(el('span','',' '));chip.appendChild(el('b','',count));}
const mark=MARKERS[state]||'';
if(mark){chip.appendChild(el('span','',' '));chip.appendChild(el('span','',mark));}
const jump=(hit&&(hit.jumpUrl||hit.url))||'';
chip.setAttribute('title',(hit&&(hit.itemName||hit.title||jump))||state);
if(jump){chip.setAttribute('data-href',jump);if(!chip.__dme2Click){chip.__dme2Click=true;chip.addEventListener('click',()=>{try{const u=chip.getAttribute('data-href');if(u&&typeof window!=='undefined'&&typeof window.open==='function')window.open(u,'_blank','noopener');}catch(e){}});}}
return true;
};
const setProgress=(key,done,total)=>{const p=refs&&refs[key]&&refs[key].progress;if(p)p.textContent=`${done}/${total}`;};
const fmtK=(n)=>{const v=Number(n)||0;return v>=10000?`${(v/10000).toFixed(1)} 万`:`${v}`;};
const renderRatings=(show)=>RATING_KEYS.filter(k=>!show||show[k]!==false).forEach(k=>{const cell=el('a','dme2-cell');cell.setAttribute('data-rating',k);appendAll(cell,el('span','k',RATING_LABELS[k]),el('span','v','—'),el('span','s','等待获取'));refs.band.appendChild(cell);});
const patchRating=(key,rating)=>{
const cell=findAttr(refs.band,'data-rating',key);if(!cell)return;
let main='—',sub='';
if(rating){
if(rating.skip)sub=String(rating.note||'');
else if(key==='rt'&&rating.text){const parts=String(rating.text).split('/');main=String(parts[0]||'').trim()||'—';sub=parts[1]?`观众 ${String(parts[1]).trim()}`:'';}
else if(rating.value!=null&&Number.isFinite(Number(rating.value))){const v=Number(rating.value),sc=Number(rating.scale)||10;main=sc===10?v.toFixed(1):String(Math.round(v));sub=rating.votes?`${fmtK(rating.votes)} ${rating.unit||'人'}`:'';}
else if(rating.text)main=String(rating.text);
}
if(main==='—'&&!sub)sub='未获取';
if(rating&&rating.note&&main!=='—')sub=sub?`${rating.note} · ${sub}`:String(rating.note);
const vn=cell.querySelector('.v'),sn=cell.querySelector('.s');
if(vn)vn.textContent=main;if(sn)sn.textContent=sub;
cell.setAttribute('class','dme2-cell'+(main==='—'?' is-empty':''));
cell.setAttribute('title',(rating&&rating.title)||'');
if(rating&&rating.url){cell.setAttribute('href',rating.url);cell.setAttribute('target','_blank');}else cell.removeAttribute('href');
};
const initFilm=(film,cfg)=>{
if(!refs)mount();root.setAttribute('data-douban-id',film.doubanId);root.setAttribute('data-media-type',film.mediaType);
const keys=RATING_KEYS.filter(k=>cfg.ratings.show[k]!==false);
renderRatings(cfg.ratings.show);refs.band.style.gridTemplateColumns=`repeat(${keys.length||1},minmax(0,1fr))`;
if(cfg.media.jellyfin.enabled){addChip('media','jellyfin','Jellyfin','Jellyfin 待检索');refs.media.progress.textContent='0/1';}else refs.media.section.style.display='none';
if(cfg.pt.enabled.length){cfg.pt.enabled.forEach(id=>addChip('pt',id,id,'国外 PT 待检测'));setProgress('pt',0,cfg.pt.enabled.length);}else refs.pt.section.style.display='none';
cfg.subs.enabled.forEach(id=>addChip('subs',id,id,'字幕待检测'));refs.subs.progress.textContent='未检测';
};
const onSubDetect=(cb)=>{if(typeof cb==='function')subCbs.push(cb);};
const onSettings=(cb)=>{if(typeof cb==='function')settingsCb=cb;};
return{mount,initFilm,addChip,patch,patchRating,setProgress,onSubDetect,onSettings,el,RATING_LABELS,get refs(){return refs;},get root(){return root;},get settingsLink(){return settingsLink;}};
})();

/* RATINGS：先归实体再取分；搜索须「类型+标题」双证，绝不取第一条。 */
const RATINGS=(()=>{
const KEYS=['imdb','rt','mtc','letterboxd'];
const IMDB_H={'content-type':'application/json','accept':'application/json','origin':'https://www.imdb.com','x-imdb-client-name':'imdb-web-next-localized'};
const num=(v)=>{const n=Number(v);return Number.isFinite(n)&&n>0?n:null;};
const norm=(v)=>String(v||'').toLowerCase().replace(/^the\s+/,'').replace(/[^a-z0-9\u4e00-\u9fa5]+/g,'');
const abs=(h)=>{try{return new URL(h,'https://www.rottentomatoes.com/').href;}catch(e){return String(h||'');}};
const parseDom=(html)=>{if(!html||typeof DOMParser==='undefined')return null;try{return new DOMParser().parseFromString(String(html),'text/html');}catch(e){return null;}};
const urlFor=(k,t)=>{const q=encodeURIComponent(t.title||'');return{imdb:`https://www.imdb.com/find?q=${q}`,rt:`https://www.rottentomatoes.com/search?search=${q}`,mtc:`https://www.metacritic.com/search/${q}/`,letterboxd:`https://letterboxd.com/search/films/${q}/`}[k];};
const noteOf=(t)=>t.season?'整剧':'';
const findEntry=(data,s)=>(Array.isArray(data&&data.ratings)?data.ratings:[]).find(e=>e&&e.source===s&&num(e.value));
const fromMdb=(data,t)=>{
const out={},note=noteOf(t),qt=encodeURIComponent(t.title||'');
const imdb=findEntry(data,'imdb');if(imdb)out.imdb={source:'IMDb',value:imdb.value,scale:10,votes:imdb.votes||0,unit:'人',note,url:`https://www.imdb.com/title/${t.id}/`};
const c=findEntry(data,'tomatoes'),p=findEntry(data,'popcorn');if(c||p)out.rt={source:'Rotten Tomatoes',value:c?c.value:p.value,scale:100,votes:0,text:`${c?c.value:'—'}% / ${p?p.value:'—'}%`,title:`影评人 ${c?c.value+'%':'—'} / 观众 ${p?p.value+'%':'—'}`,note,url:`https://www.rottentomatoes.com/search?search=${qt}`};
const m=findEntry(data,'metacritic');if(m)out.mtc={source:'Metacritic',value:m.value,scale:100,votes:0,note,text:String(m.value),url:`https://www.metacritic.com/search/${qt}/`};
if(t.kind!=='show'){const lb=findEntry(data,'letterboxd');if(lb){const v=Number(lb.value);out.letterboxd={source:'Letterboxd',value:v<=5?v*2:v,scale:10,votes:lb.votes||0,url:`https://letterboxd.com/imdb/${t.id}/`};}}
return out;
};
const direct=async(k,t,cfg,end)=>{
const id=t.id,q=encodeURIComponent(t.title||''),title=String(t.title||''),timeout=Math.min(6000,cfg.ratings.deadlineMs),note=noteOf(t);
if(k==='imdb'){
 if(t.fetched)return t.rating?{source:'IMDb',value:t.rating,scale:10,votes:t.votes||0,unit:'人',note,url:`https://www.imdb.com/title/${id}/`}:null;
 if(t.season&&t.scope!=='series')return null;   /* 季页无整剧身份则宁缺勿错 */
 const query='query($id: ID!){title(id:$id){ratingsSummary{aggregateRating voteCount}}}';
 const res=await CORE.request({method:'POST',url:'https://api.graphql.imdb.com/',headers:IMDB_H,data:JSON.stringify({query,variables:{id}}),json:true,timeout,deadline:end});
 const rs=res.state==='ok'&&res.data&&res.data.data&&res.data.data.title&&res.data.data.title.ratingsSummary,v=rs&&num(rs.aggregateRating);if(!v)return null;
 return{source:'IMDb',value:v,scale:10,votes:Number(rs.voteCount)||0,unit:'人',note,url:`https://www.imdb.com/title/${id}/`};
}
if(k==='rt'){
 const res=await CORE.request({url:`https://www.rottentomatoes.com/search?search=${q}`,timeout,deadline:end});
 const doc=res.state==='ok'&&parseDom(res.data);if(!doc)return null;
 const want=t.kind==='show'?'/tv/':'/m/',name=norm(title),year=String(t.year||'');
 /* 类型按 href 判定；属性名双读；标题全等才认。 */
 const rows=[...doc.querySelectorAll('search-page-media-row')].map(r=>{const a=r.querySelector('a[data-qa="info-name"]'),href=abs(a&&a.getAttribute('href'));return{title:String((a&&a.textContent)||'').trim(),href,score:num(r.getAttribute('tomatometer-score'))||num(r.getAttribute('tomatometerscore')),year:r.getAttribute('release-year')||r.getAttribute('releaseyear')||r.getAttribute('startyear')||''};}).filter(x=>x.href.indexOf(want)>=0&&x.score&&norm(x.title)===name);
 const hit=t.kind==='show'?rows[0]:rows.filter(x=>!year||String(x.year)===year)[0];
 if(!hit)return null;
 return{source:'Rotten Tomatoes',value:hit.score,scale:100,votes:0,text:`${hit.score}%`,title:`影评人 ${hit.score}%`,note,url:hit.href};
}
if(k==='mtc'){
 const slug=title.replace(/&/g,'and').toLowerCase().replace(/[^a-z0-9\s]/g,'').trim().replace(/\s+/g,'-');if(!slug)return null;
 const kind=t.kind==='show'?'shows':'movies';
 const res=await CORE.request({url:`https://backend.metacritic.com/${kind}/metacritic/${slug}/web`,headers:{accept:'application/json'},json:true,timeout,deadline:end});
 const item=res.state==='ok'&&res.data&&res.data.data&&res.data.data.item;if(!item)return null;
 const cs=item.criticScoreSummary||{},v=num(cs.score!=null?cs.score:item.score);if(!v)return null;
 return{source:'Metacritic',value:Math.round(v),scale:100,votes:Number(cs.reviewCount)||0,unit:'篇',note,text:String(Math.round(v)),url:`https://www.metacritic.com/${kind==='shows'?'tv':'movie'}/${slug}/`};
}
if(t.kind==='show')return{skip:true,note:'剧集不收录'};   /* LB 只收电影 */
const res=await CORE.request({url:`https://letterboxd.com/imdb/${id}/`,timeout,deadline:end});
const doc=res.state==='ok'&&parseDom(res.data);if(!doc)return null;
for(const s of [...doc.querySelectorAll('script[type="application/ld+json"]')]){
 let raw=String(s.textContent||'').trim(),a=raw.indexOf('{'),b=raw.lastIndexOf('}');if(a<0||b<=a)continue;
 let data;try{data=JSON.parse(raw.slice(a,b+1));}catch(e){continue;}
 for(const entry of [].concat(data&&data['@graph']||data||[])){
  const v=num(entry&&entry.aggregateRating&&entry.aggregateRating.ratingValue);if(!v)continue;
  const meta=doc.querySelector('meta[property="og:url"]');
  return{source:'Letterboxd',value:v<=5?v*2:v,scale:10,votes:Number(entry.aggregateRating.ratingCount)||0,url:(meta&&meta.getAttribute('content'))||`https://letterboxd.com/imdb/${id}/`};
 }
}
return null;
};
const finish=(out,wanted,t)=>{wanted.forEach(k=>{if(out[k])UI.patchRating(k,out[k]);else UI.patchRating(k,t.kind==='show'&&k==='letterboxd'?{skip:true,note:'剧集不收录'}:{title:'未获取，点击去站点搜索',url:urlFor(k,t)});});return out;};
const run=async(film,cfg,ent)=>{
const t=ent||ENTITY.self(film),wanted=KEYS.filter(k=>cfg.ratings.show[k]!==false);
if(!t.id){wanted.forEach(k=>UI.patchRating(k,{title:'未获取 IMDb ID，点击去站点搜索',url:urlFor(k,t)}));return{};}
const end=Date.now()+cfg.ratings.deadlineMs,key=cfg.ratings.mdblistApiKey,mdb=!!key&&!(t.season&&t.scope!=='series');
if(mdb){
 const res=await CORE.cachedRequest({url:`https://api.mdblist.com/imdb/${t.kind}/${t.id}?apikey=${encodeURIComponent(key)}`,json:true,timeout:Math.min(6000,cfg.ratings.deadlineMs),deadline:end},'rating',`mdb|${t.kind}|${t.id}`,CORE.TTL.rating);
 if(res.state==='ok'&&res.data&&Array.isArray(res.data.ratings))return finish(fromMdb(res.data,t),wanted,t);
 if(res.state==='timeout'||res.state==='abort'){wanted.forEach(k=>UI.patchRating(k,{title:'评分请求超时，点击去站点搜索',url:urlFor(k,t)}));return{};}
}
const list=await CORE.mapLimit(wanted,4,k=>direct(k,t,cfg,end)),out={};
wanted.forEach((k,i)=>{if(list[i])out[k]=list[i];});
return finish(out,wanted,t);
};
return{run};
})();
/* MEDIA（仅 Jellyfin）：季页可命中整剧；≤4 次查询，失败后按 IMDb 全库扫描兜底。 */
const MEDIA=(()=>{
const TIMEOUT=6000,DEADLINE=12000,SCAN_CAP=3000;
const baseOf=(u)=>String(u||'').trim().replace(/\/+$/,'').replace(/\/web$/,'').replace(/\/+$/,'');
const norm=(v)=>String(v||'').replace(/&/g,'and').toLowerCase().replace(/[^a-z0-9\u4e00-\u9fa5]+/g,'');
const imdbOf=(item)=>{const p=(item&&(item.ProviderIds||item.providerIds))||{},v=String(p.Imdb||p.IMDB||p.imdb||'').trim().toLowerCase();return /^tt\d+$/.test(v)?v:(/^\d+$/.test(v)?`tt${v}`:'');};
const titleOf=(i)=>String((i&&(i.Name||i.OriginalTitle))||'').trim();
const itemsOf=(data)=>(data&&data.Items)||[];
const termOf=(film)=>film.titleLatin&&/[a-z]/i.test(film.titleLatin)?film.titleLatin:(film.titleZh||'');
const searchUrl=(base,term)=>`${base}/web/#/search?query=${encodeURIComponent(term||'')}`;
/* 实测仅 Authorization 有效，三头同发兼容。 */
const authHeaders=(key)=>({Authorization:`MediaBrowser Client="DME2", Device="Brave", DeviceId="dme2-web", Version="2.0.3", Token="${key}"`,'X-Emby-Token':key,'X-MediaBrowser-Token':key,Accept:'application/json'});
const itemUrl=(base,item)=>{const id=encodeURIComponent((item&&item.Id)||''),sid=encodeURIComponent((item&&item.ServerId)||'');return id?`${base}/web/#/details?id=${id}${sid?`&serverId=${sid}`:''}`:'';};
/* 打分：IMDb100/全等40/包含20/同年8/差一年4/季页整剧6 */
const pickBest=(items,film)=>{
const list=Array.isArray(items)?items:[],imdb=film.imdbId,year=Number(film.year)||0;
if(!list.length)return null;
const names=[film.titleLatin,film.titleZh,...(film.aka||[])].map(norm).filter((v,i,a)=>v&&a.indexOf(v)===i);
const score=i=>{const n=norm(titleOf(i)),y=Number(i.ProductionYear||i.year)||0;let s=0;
 if(film.isSeason&&year&&y>year+2)return -1;   /* 晚于本季首播两年者视为重启版 */
 if(imdb&&imdbOf(i)===imdb)s+=100;
 if(names.some(t=>n&&n===t))s+=40;else if(names.some(t=>n&&(n.indexOf(t)>=0||t.indexOf(n)>=0)))s+=20;
 if(year&&y===year)s+=8;else if(year&&y&&Math.abs(y-year)<=1)s+=4;
 if(film.isSeason&&String(i.Type||'')==='Series')s+=6;
 return s;};
let best=null;for(const i of list){const s=score(i);if(!best||s>best.s)best={i,s};}
if(!best||best.s<20)return null;
if(imdb&&imdbOf(best.i)!==imdb&&!film.isSeason)return null;
return best.i;
};
/* 查询顺序：英文名 → IMDb → 中文名 → 又名。 */
const queries=(film)=>{
const la=/[a-z]/i.test(film.titleLatin||'')?film.titleLatin:'',qs=[];
const add=(v)=>{if(v&&!qs.some(q=>q.v===v))qs.push({kind:'term',v});};
add(la||film.titleZh);
if(film.imdbId)qs.push({kind:'imdb',v:film.imdbId});
add(film.titleZh);
(film.aka||[]).slice(0,1).forEach(add);
return qs;
};
const requestUrl=(base,key,q)=>{
const fields=encodeURIComponent('ProviderIds,ProductionYear,OriginalTitle,Path,MediaSources,ServerId');
const params=`Recursive=true&IncludeItemTypes=Movie,Series&Limit=24&Fields=${fields}&api_key=${encodeURIComponent(key)}`;
return`${base}/Items?${params}&${q.kind==='imdb'?`AnyProviderIdEquals=${encodeURIComponent(`imdb.${q.v}`)}`:`SearchTerm=${encodeURIComponent(q.v)}`}`;
};
const listUrl=(base,key,limit)=>`${base}/Items?Recursive=true&IncludeItemTypes=Movie,Series&Limit=${limit}&EnableImages=false${limit?`&Fields=${encodeURIComponent('ProviderIds,ProductionYear')}`:''}&api_key=${encodeURIComponent(key)}`;
const seasonUrl=(base,key,id)=>`${base}/Shows/${encodeURIComponent(id)}/Seasons?Fields=IndexNumber&api_key=${encodeURIComponent(key)}`;
const run=async(film,cfg)=>{
const c=cfg.media.jellyfin,base=baseOf(c.base_url),key=String(c.api_key||'').trim(),fallback=searchUrl(base,termOf(film)),end=Date.now()+DEADLINE;
let hit=null,lastState='',best=null;
if(!c.enabled||!base||!key)hit={found:false,state:'none',label:'未配置',itemName:'',jumpUrl:fallback,title:'未配置 Jellyfin 地址或 API Key'};
else{
const headers=authHeaders(key),fp=String(key).slice(-4);
for(const q of queries(film)){
 if(Date.now()>end){lastState='timeout';break;}
 const res=await CORE.cachedRequest({url:requestUrl(base,key,q),headers,json:true,timeout:TIMEOUT,deadline:end,isEmpty:d=>!itemsOf(d).length},'media',`jf|${base}|${q.kind}|${q.v}|${fp}`,CORE.TTL.hit);
 if(res.state!=='ok'){lastState=res.status===401?'unauthorized':res.state;continue;}
 best=pickBest(itemsOf(res.data),film);
 if(best)break;
}
/* 兜底：先探容量，小库才拉全量（服务端忽略 AnyProviderIdEquals）。 */
if(!best&&film.imdbId&&Date.now()<end&&lastState!=='unauthorized'&&lastState!=='blocked'){
 const cnt=await CORE.cachedRequest({url:listUrl(base,key,0),headers,json:true,timeout:TIMEOUT,deadline:end},'media',`jfcount|${base}|${fp}`,CORE.TTL.negative);
 if(cnt.state==='ok'&&(Number(cnt.data.TotalRecordCount)||0)<=SCAN_CAP){
  const scan=await CORE.cachedRequest({url:listUrl(base,key,SCAN_CAP),headers,json:true,timeout:8000,deadline:end,isEmpty:d=>!itemsOf(d).length},'media',`jfscan|${base}|${fp}`,CORE.TTL.hit);
  if(scan.state==='ok'){const all=itemsOf(scan.data);
   /* 实体化后 imdbId 已是整剧，仍保留标题兜底。 */
   best=all.filter(i=>imdbOf(i)===film.imdbId)[0]||pickBest(all,film);}
 }
}
if(best){
const isSeries=String(best.Type||'')==='Series';
let url=itemUrl(base,best),label='已入库';
if(isSeries&&film.isSeason){
 label='已入库（整剧）';
 if(film.season>0){
  const sr=await CORE.cachedRequest({url:seasonUrl(base,key,best.Id),headers,json:true,timeout:TIMEOUT,deadline:end},'media',`jfseason|${base}|${best.Id}|${film.season}|${fp}`,CORE.TTL.hit);
  const seasons=(sr.state==='ok'&&sr.data&&Array.isArray(sr.data.Items))?sr.data.Items:[];
  const t=seasons.filter(s=>Number(s.IndexNumber)===Number(film.season))[0];
  if(t){url=itemUrl(base,Object.assign({},t,{ServerId:t.ServerId||best.ServerId}));label=`已入库（第${film.season}季）`;}
 }
}
const path=best.Path||(best.MediaSources&&best.MediaSources[0]&&best.MediaSources[0].Path)||'',name=(String(path).replace(/\\/g,'/').split('/').pop()||'')||titleOf(best);
hit={found:true,state:'found',label,itemName:name,title:titleOf(best),jumpUrl:url};
}
}
if(!hit){const state=lastState||'none';hit={found:false,state,label:state==='none'?'未入库':'Jellyfin',itemName:'',jumpUrl:fallback,title:state==='none'?'Jellyfin 未找到匹配条目':state==='unauthorized'?'API Key 无效（401），请在设置中重新生成':`Jellyfin 请求${state}`};}
if(c.enabled){UI.patch('media','jellyfin',hit);UI.setProgress('media',1,1);}
return{jellyfin:hit};
};
return{run,termOf,pickBest,itemUrl,searchUrl,authHeaders};
})();
/* PT：12 站，只缓存命中 */
const PT=(()=>{
const loginBody=(t)=>/<input[^>]+type=["']?password["']?/i.test(String(t||''))||/(请先登录|尚未登录|需要登录|not logged in|you need to log in)/i.test(String(t||''));
const tmpl=(tpl,film)=>String(tpl||'')
.replace(/\{imdb\}/g,film.imdbId||'')
.replace(/\{imdbno\}/g,(film.imdbId||'').replace(/^tt/,''))
.replace(/\{name\}/g,encodeURIComponent(film.titleLatin||film.titleZh||''))
.replace(/\{ch\}/g,encodeURIComponent(film.titleZh||film.titleLatin||''));
const countNodes=(doc,sel)=>String(sel||'').split(',').reduce((n,s)=>{try{return n+(s.trim()?doc.querySelectorAll(s.trim()).length:0);}catch(e){return n;}},0);
const evaluate=(site,res)=>{
const body=String(res.data||res.responseText||''),state=CORE.classify(Object.assign({},res,{responseText:body}),{url:res.url});
if(state==='blocked')return{state:'blocked',count:0,title:'站点受限'};
if(state==='login'||(state==='ok'&&loginBody(body)))return{state:'login',count:0,title:'需登录'};
if(state!=='ok')return{state,count:0,title:`站点请求${state}`};
if(!site.selector)return{state:'ok',count:0,title:'站点已连接'};
try{
 const doc=typeof DOMParser!=='undefined'?new DOMParser().parseFromString(body,'text/html'):null;
 if(!doc)return{state:'error',count:0,title:'无法解析页面'};
 const count=countNodes(doc,site.selector),neg=site.negativeSelector?countNodes(doc,site.negativeSelector):0;
 if(count>0&&!neg)return{state:'found',count,title:`找到 ${count} 个资源`};
 return{state:'none',count:0,title:'未找到资源'};
}catch(e){return{state:'error',count:0,title:'解析错误'};}
};
const run=async(film,cfg)=>{
const sites=PT_SITES.filter(s=>cfg.pt.enabled.includes(s.id)),out={},end=Date.now()+cfg.pt.timeoutMs+2000;
let done=0;
await CORE.mapLimit(sites,cfg.pt.concurrency,async site=>{
 const url=tmpl(site.url,film),needsImdb=/\{imdb|\{imdbno\}/.test(site.url);
 let hit;
 if(needsImdb&&!film.imdbId)hit={state:'noimdb',count:0,jumpUrl:url,title:'缺少 IMDb，点击去站点搜索'};
 else{
  const key=`${site.id}|${url}`,cached=CORE.cacheGet('pt',key);
  if(cached){const n=Number(cached.data&&cached.data.count)||1;hit={state:'found',count:n,jumpUrl:url,title:`找到 ${n} 个资源（缓存）`};}
  else{
   const res=await CORE.request({url,timeout:Math.min(cfg.pt.timeoutMs,site.timeoutMs||7000),deadline:end});
   hit=evaluate(site,res);hit.jumpUrl=url;
   if(hit.state==='found')CORE.cacheSet('pt',key,{count:hit.count},CORE.TTL.hit,res.status);
  }
 }
 hit.label=site.name||site.id;out[site.id]=hit;UI.patch('pt',site.id,hit);done++;UI.setProgress('pt',done,sites.length);
});
return out;
};
return{run,evaluate,tmpl,countNodes,loginBody};
})();
/* SUBS：4 站，点击触发，只缓存命中与空结果 */
const SUBS=(()=>{
const tmpl=PT.tmpl,loginBody=PT.loginBody;
const evaluate=(site,res)=>{
const body=String(res.data||res.responseText||''),state=CORE.classify(Object.assign({},res,{responseText:body}),{url:res.url});
if(state!=='ok')return{state,count:0,title:state==='login'?'需登录':state==='blocked'?'站点受限':`字幕站请求${state}`};
if(loginBody(body))return{state:'login',count:0,title:'需登录'};
if(!site.selector)return{state:'none',count:0,title:'站点已连接，无结果选择器'};
try{const doc=typeof DOMParser!=='undefined'?new DOMParser().parseFromString(body,'text/html'):null;if(!doc)return{state:'error',count:0,title:'无法解析页面'};
const count=PT.countNodes(doc,site.selector);return count>0?{state:'found',count,title:`找到 ${count} 条字幕`}:{state:'none',count:0,title:'未找到字幕'};}catch(e){return{state:'error',count:0,title:'解析错误'};}
};
const run=async(film,cfg)=>{
const sites=SUB_SITES.filter(s=>cfg.subs.enabled.includes(s.id)),out={},end=Date.now()+(Number(cfg.subs.timeoutMs)||6000)+2000;
let done=0;
await CORE.mapLimit(sites,cfg.subs.concurrency,async site=>{
const url=tmpl(site.url,film),key=`${site.id}|${url}`;let hit;
if(site.needsImdb&&!film.imdbId)hit={state:'noimdb',count:0,jumpUrl:url,title:'缺少 IMDb，点击去站点搜索'};
else{
const cached=CORE.cacheGet('subs',key);
if(cached){const n=Number(cached.data&&cached.data.count)||1;hit={state:'found',count:n,jumpUrl:url,title:`找到字幕（缓存）`};}
else{
const res=await CORE.request({url,timeout:Math.min(Number(cfg.subs.timeoutMs)||6000,7000),deadline:end});
hit=evaluate(site,res);hit.jumpUrl=url;
if(hit.state==='found')CORE.cacheSet('subs',key,{count:hit.count},CORE.TTL.hit,res.status);
else if(hit.state==='none')CORE.cacheSet('subs',key,{count:0},CORE.TTL.negative,res.status);
}
}
hit.label=site.id;out[site.id]=hit;UI.patch('subs',site.id,hit);done++;UI.setProgress('subs',done,sites.length);
});
return out;
};
return{run,evaluate,tmpl};
})();
/* SETTINGS：四页签本地配置，不发请求、不重跑任务链 */
const SETTINGS=(()=>{
const D=typeof document!=='undefined'?document:null,el=UI.el,RL=UI.RATING_LABELS,RK=['imdb','rt','mtc','letterboxd'];
const TABS=[['ratings','评分'],['media','媒体库'],['pt','PT 站'],['subs','字幕']];
let mask=null,refs=null;
const val=(n)=>(n&&typeof n.value==='string'?n.value:'');
const mkField=(type,v,ph)=>{const n=el('input');n.type=type;n.value=v==null?'':String(v);if(ph)n.setAttribute('placeholder',ph);return n;};
const mkBox=(v,attr,k)=>{const n=el('input');n.type='checkbox';n.checked=!!v;if(attr)n.setAttribute(attr,k);return n;};
const row=(t,c)=>{const r=el('div','dme2-f');r.appendChild(el('label','',t));r.appendChild(c);return r;};
const grid=(items,attr,hits)=>{const g=el('div','dme2-grid'),list=[];items.forEach(([id,label])=>{const l=el('label'),b=mkBox(hits.includes(id),attr,id);l.appendChild(b);l.appendChild(el('span','',label));g.appendChild(l);list.push({id,node:b});});return{g,list};};
const say=(t)=>{if(refs)refs.msg.textContent=String(t||'');};
const setTab=(k)=>{if(!refs)return;TABS.forEach(([x])=>{refs.tabRefs[x].setAttribute('data-active',x===k?'1':'0');const p=refs.paneRefs[x];p.setAttribute('data-active',x===k?'1':'0');p.style.display=x===k?'block':'';});};
const sync=()=>{if(!refs)return;const c=CONFIG.get(),f=refs.f;
f.mdb.value=c.ratings.mdblistApiKey;
refs.show.forEach(x=>{x.node.checked=c.ratings.show[x.id]!==false;});
f.jfEnabled.checked=!!c.media.jellyfin.enabled;f.jfUrl.value=c.media.jellyfin.base_url;f.jfKey.value=c.media.jellyfin.api_key;
refs.pt.forEach(x=>{x.node.checked=c.pt.enabled.includes(x.id);});
f.ptConc.value=c.pt.concurrency;f.ptTimeout.value=c.pt.timeoutMs;
refs.subs.forEach(x=>{x.node.checked=c.subs.enabled.includes(x.id);});
f.subsAuto.checked=!!c.subs.auto;f.subsConc.value=c.subs.concurrency;f.subsTimeout.value=c.subs.timeoutMs;say('');};
const readForm=()=>{const f=refs.f,pick=(a)=>a.filter(x=>x.node.checked).map(x=>x.id);
return{ratings:{mdblistApiKey:val(f.mdb).trim(),show:refs.show.reduce((o,x)=>(o[x.id]=!!x.node.checked,o),{})},
media:{jellyfin:{enabled:!!f.jfEnabled.checked,base_url:val(f.jfUrl).trim(),api_key:val(f.jfKey).trim()}},
pt:{enabled:pick(refs.pt),concurrency:clampInt(val(f.ptConc),1,12,DEFAULT_CONFIG.pt.concurrency),timeoutMs:clampInt(val(f.ptTimeout),1000,20000,DEFAULT_CONFIG.pt.timeoutMs)},
subs:{enabled:pick(refs.subs),auto:!!f.subsAuto.checked,concurrency:clampInt(val(f.subsConc),1,8,DEFAULT_CONFIG.subs.concurrency),timeoutMs:clampInt(val(f.subsTimeout),1000,20000,DEFAULT_CONFIG.subs.timeoutMs)}};};
const testJf=async()=>{
if(!refs)return '';
const f=refs.f,base=val(f.jfUrl).trim().replace(/\/+$/,'').replace(/\/web$/,'').replace(/\/+$/,''),key=val(f.jfKey).trim();
const out=(t)=>{if(f.jfMsg)f.jfMsg.textContent=t;say(t);return t;};
if(!base)return out('请先填服务地址');
out('测试中…');
const pub=await CORE.request({url:`${base}/System/Info/Public`,json:true,timeout:5000});
if(pub.state!=='ok')return out(`地址不可达：${pub.status||pub.state}${pub.status===502?'（代理后端未启动）':''}`);
if(!key)return out('地址可达，但未填 API Key');
const srv=[(pub.data&&pub.data.ServerName)||'',(pub.data&&pub.data.Version)||''].filter(Boolean).join(' ');
/* 与运行时同头；api_key 仅兼容旧版。 */
const r=await CORE.request({url:`${base}/Items?Limit=1&api_key=${encodeURIComponent(key)}`,headers:MEDIA.authHeaders(key),timeout:6000,json:true});
if(r.state==='ok'&&r.data&&Array.isArray(r.data.Items))return out(`连接成功：${srv||'Jellyfin'} 鉴权通过，库内 ${Number(r.data.TotalRecordCount)||r.data.Items.length} 条`);
if(r.status===401)return out('地址可达，但 API Key 无效（401）：到 Jellyfin 控制台→API 密钥重新生成后重试');
if(r.status===403)return out('地址可达，Key 权限不足（403）：请用管理员 Key');
return out(`地址可达，Items 请求失败：${r.status||r.state}`);
};
const save=()=>{if(!refs)return null;const next=CONFIG.save(readForm());say('已保存，正在刷新…');log('settings saved',{pt:next.pt.enabled.length,subs:next.subs.enabled.length,hasMdbKey:!!next.ratings.mdblistApiKey});setTimeout(()=>{try{if(typeof location!=='undefined'&&typeof location.reload==='function')location.reload();}catch(e){}},400);return next;};
const exportCfg=()=>{if(!refs)return '';const t=CONFIG.exportText();refs.area.value=t;refs.area.style.display='block';say('已导出到下方文本框，可复制保存');return t;};
const importCfg=()=>{if(!refs)return false;const raw=val(refs.area).trim();if(!raw){refs.area.style.display='block';say('请先粘贴配置 JSON');return false;}try{CONFIG.importText(raw);sync();say('导入成功，已载入配置');return true;}catch(e){say('导入失败：'+String((e&&e.message)||e));return false;}};
const build=()=>{
const c=CONFIG.get(),f={};
mask=el('div','dme2-mask');mask.id='dme2-settings';
const dlg=el('div','dme2-dlg'),head=el('h3'),x=el('button','dme2-close','×'),tabs=el('div','dme2-tabs'),panes=el('div'),tabRefs={},paneRefs={};
head.appendChild(el('span','','豆瓣电影增强助手 2.0 设置'));head.appendChild(x);
TABS.forEach(([k,t])=>{const b=el('button','dme2-tab',t);b.setAttribute('data-tab',k);b.addEventListener('click',()=>setTab(k));tabs.appendChild(b);tabRefs[k]=b;const p=el('div','dme2-pane');p.setAttribute('data-pane',k);panes.appendChild(p);paneRefs[k]=p;});
const sg=grid(RK.map(k=>[k,RL[k]]),'data-show',RK.filter(k=>c.ratings.show[k]!==false));
f.mdb=mkField('password',c.ratings.mdblistApiKey,'留空则四路直连降级');
paneRefs.ratings.appendChild(row('MDBList API Key',f.mdb));paneRefs.ratings.appendChild(row('显示项',sg.g));
const jf=c.media.jellyfin;
f.jfEnabled=mkBox(jf.enabled,'data-jf','on');f.jfUrl=mkField('text',jf.base_url,'http://192.168.1.2:8096');f.jfKey=mkField('password',jf.api_key,'Jellyfin API Key');
paneRefs.media.appendChild(row('启用 Jellyfin',f.jfEnabled));paneRefs.media.appendChild(row('服务地址',f.jfUrl));paneRefs.media.appendChild(row('API Key',f.jfKey));
f.jfTest=el('button','dme2-btn','测试连接');f.jfTest.setAttribute('data-act','test-jf');f.jfMsg=el('span','','');f.jfMsg.style.marginLeft='8px';f.jfMsg.style.color='#666';f.jfTest.addEventListener('click',testJf);
const tw=el('span');tw.appendChild(f.jfTest);tw.appendChild(f.jfMsg);paneRefs.media.appendChild(row('连接测试',tw));
const pg=grid(PT_SITES.map(s=>[s.id,s.name||s.id]),'data-pt',c.pt.enabled);
f.ptConc=mkField('number',c.pt.concurrency);f.ptTimeout=mkField('number',c.pt.timeoutMs);
paneRefs.pt.appendChild(row('启用站点',pg.g));paneRefs.pt.appendChild(row('并发数',f.ptConc));paneRefs.pt.appendChild(row('单站超时 ms',f.ptTimeout));
const ub=grid(SUB_SITES.map(s=>[s.id,s.name||s.id]),'data-sub',c.subs.enabled);
f.subsAuto=mkBox(c.subs.auto,'data-subs','auto');f.subsConc=mkField('number',c.subs.concurrency);f.subsTimeout=mkField('number',c.subs.timeoutMs);
paneRefs.subs.appendChild(row('启用站点',ub.g));paneRefs.subs.appendChild(row('加载后自动检测',f.subsAuto));paneRefs.subs.appendChild(row('并发数',f.subsConc));paneRefs.subs.appendChild(row('单站超时 ms',f.subsTimeout));
const foot=el('div','dme2-foot'),bExp=el('button','dme2-btn','导出配置'),bImp=el('button','dme2-btn','导入配置'),msg=el('span','dme2-msg',''),bSave=el('button','dme2-btn','保存并刷新'),area=el('textarea','dme2-area');
bExp.setAttribute('data-act','export');bImp.setAttribute('data-act','import');bSave.setAttribute('data-act','save');bSave.setAttribute('data-primary','1');
foot.appendChild(bExp);foot.appendChild(bImp);foot.appendChild(msg);foot.appendChild(bSave);
area.setAttribute('placeholder','粘贴配置 JSON 后点「导入配置」');
bExp.addEventListener('click',exportCfg);bImp.addEventListener('click',importCfg);bSave.addEventListener('click',save);x.addEventListener('click',close);
dlg.appendChild(head);dlg.appendChild(tabs);dlg.appendChild(panes);dlg.appendChild(foot);dlg.appendChild(area);mask.appendChild(dlg);
refs={mask,dlg,area,msg,tabRefs,paneRefs,f,show:sg.list,pt:pg.list,subs:ub.list};setTab('ratings');sync();return mask;};
const open=()=>{if(!D)return null;if(!mask)build();else sync();if(mask.parentNode==null&&D.body)D.body.appendChild(mask);mask.style.display='flex';return mask;};
const close=()=>{if(mask)mask.style.display='none';};
return{open,close,save,testJf,readForm,sync,setTab,exportCfg,importCfg,get refs(){return refs;},get mask(){return mask;}};
})();
/* BOOT */
const BOOT=()=>{
try{if(typeof GM_registerMenuCommand==='function')GM_registerMenuCommand('DME2 设置',()=>SETTINGS.open());}catch(e){}
const cfg=CONFIG.load(),film=IDENTITY.parse(typeof document!=='undefined'?document:null);
let subsRunning=false,subsPromise=Promise.resolve({});
const elapsed={};
const perf=()=>{const s=CORE.stats(),o={totalMs:Date.now()-T0,chainMs:{...elapsed},requests:s.requests,cacheHits:s.cacheHits,dedupHits:s.dedupHits,hosts:s.hosts,subsRunning};try{console.table(o.hosts);}catch(e){}log('perf',o);return o;};
const api={version:'2.0.3',stage:10,CONFIG,CORE,IDENTITY,ENTITY,UI,RATINGS,MEDIA,PT,SUBS,SETTINGS,PT_SITES,SUB_SITES,perf,getConfig:CONFIG.get,openSettings:SETTINGS.open,stats:CORE.stats};
if(!film){log('not a movie subject page, idle');if(typeof window!=='undefined')window.__DME2__=Object.assign(api,{film:null,idle:true});return;}
UI.mount();UI.initFilm(film,cfg);UI.onSettings(()=>SETTINGS.open());
const stamp=(n,p)=>{p.then(()=>{elapsed[n]=Date.now()-T0;},()=>{elapsed[n]=Date.now()-T0;});return p;};
/* 季页先归一身份，四链统一用母剧 ID。 */
const wantEnt=film.mediaType==='show'&&!!film.imdbId&&(Object.keys(cfg.ratings.show).some(k=>cfg.ratings.show[k]!==false)||!!cfg.pt.enabled.length||!!cfg.subs.auto);
/* 电影页零等待；季页先归一身份再起跑。 */
let entCache=wantEnt?null:ENTITY.self(film);
const entP=wantEnt?ENTITY.resolve(film,cfg).catch(()=>ENTITY.self(film)):null;
const via=(fn)=>entCache?fn(entCache):entP.then(fn);
const srcOf=(e)=>Object.assign({},film,{imdbId:e.id||film.imdbId});
const ratingsPromise=stamp('ratings',via(e=>RATINGS.run(film,cfg,e)).catch(e=>{log('ratings failed',String(e));return{};}));
const mediaPromise=stamp('media',via(e=>MEDIA.run(srcOf(e),cfg)).catch(e=>{log('media failed',String(e));return{};}));
const ptPromise=stamp('pt',via(e=>PT.run(srcOf(e),cfg)).catch(e=>{log('pt failed',String(e));return{};}));
const startSubs=()=>{if(subsRunning)return subsPromise;subsRunning=true;subsPromise=stamp('subs',via(e=>SUBS.run(srcOf(e),cfg)).catch(e=>{log('subs failed',String(e));return{};})).then(v=>{subsRunning=false;return v;});return subsPromise;};
UI.onSubDetect(startSubs);
if(cfg.subs.auto)startSubs();
if(typeof window!=='undefined')window.__DME2__=Object.assign(api,{film,entity:entCache,ratingsPromise,mediaPromise,ptPromise,subsPromise:()=>subsPromise,startSubs});
if(entP)entP.then(e=>{entCache=e;api.entity=e;log('ui ready',{type:film.mediaType,pageImdb:film.imdbId,imdb:e.id,scope:e.scope});});
};
const doc=typeof document!=='undefined'?document:null;
if(!doc||doc.readyState!=='loading')BOOT();else doc.addEventListener('DOMContentLoaded',BOOT,{once:true});
})();