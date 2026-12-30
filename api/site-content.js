const {testStripeKey}=require("../lib/stripe-key");
module.exports = async function handler(req,res){
 res.setHeader("Cache-Control","no-store");
 res.setHeader("X-Content-Type-Options","nosniff");
 res.setHeader("X-Robots-Tag","noindex, nofollow, noarchive");
 // 每天定时任务：把已结束的演出归入“过往演出”（只接受 Vercel 定时任务或带 CRON_SECRET 的请求）
 if(String(req.url||'').includes('task=archive')){
  const secret=process.env.CRON_SECRET;const auth=String(req.headers.authorization||'');
  const ok=secret?auth==='Bearer '+secret:/^vercel-cron\//.test(String(req.headers['user-agent']||''));
  res.setHeader("Content-Type","application/json; charset=utf-8");
  if(!ok){res.statusCode=401;return res.end(JSON.stringify({error:"Not allowed"}));}
  try{const out=await require("../lib/archive").run();res.statusCode=200;return res.end(JSON.stringify(out));}
  catch(err){console.error('archive failed',err&&err.message);res.statusCode=500;return res.end(JSON.stringify({error:"archive failed"}));}
 }
 if(req.method!=="GET"){res.setHeader("Allow","GET");res.statusCode=405;return res.end(JSON.stringify({error:"Method not allowed"}));}
 const url=(process.env.SUPABASE_URL||"").replace(/\/$/,"");const key=process.env.SUPABASE_SECRET_KEY;
 if(!url||!key){res.statusCode=503;res.setHeader("Content-Type","application/json; charset=utf-8");return res.end(JSON.stringify({error:"CMS content is not configured"}));}
 try{const r=await fetch(url+"/rest/v1/site_content?content_key=in.(home,shows,gallery,memberFree)&select=content_key,content_value",{headers:{apikey:key,Authorization:"Bearer "+key}});if(!r.ok)throw new Error("content read failed");const rows=await r.json();const content={};for(const row of rows){const value=row.content_value||{};content[row.content_key]=(row.content_key==='home'||row.content_key==='memberFree')?value:{items:(value.items||[]).filter(x=>x.published===true)}}content.membershipOpen=testStripeKey().ok;content.membershipVisible=process.env.MEMBERSHIP_VISIBLE==='on'||process.env.VERCEL_ENV!=='production';content.merchVisible=process.env.MERCH_VISIBLE==='on'||process.env.VERCEL_ENV!=='production';content.phoneLogin=process.env.PHONE_LOGIN==='on'||process.env.VERCEL_ENV!=='production';res.statusCode=200;res.setHeader("Content-Type","application/json; charset=utf-8");return res.end(JSON.stringify(content));}
 catch(_){res.statusCode=503;res.setHeader("Content-Type","application/json; charset=utf-8");return res.end(JSON.stringify({error:"CMS content is not available"}));}
};
