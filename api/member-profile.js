const {send,user,db,memberFor}=require('../lib/server');
const {upsertWalletPass,walletConfigured}=require('../lib/fulfil');
// 会员本人资料：基本信息、会员状态、方案、专属折扣码、钱包卡链接
// 内部测试登录和意见反馈也放在这个接口（?action=…），避免超过 Vercel 函数数量上限
const T=require('../lib/testing');
function actionOf(req){return String((req.query&&req.query.action)||new URL(req.url||'/','http://x').searchParams.get('action')||'')}
function bodyOf(req){try{return typeof req.body==='string'?JSON.parse(req.body):(req.body||{})}catch{return {}}}
module.exports=async function(req,res){
  const action=actionOf(req);
  if(action){
    try{
      if(req.method==='POST'&&action==='test-login')return await T.testLogin(req,res,bodyOf(req));
      if(req.method==='POST'&&action==='feedback')return await T.feedback(req,res,bodyOf(req));
      if(req.method==='GET'&&action==='feedback-list')return await T.listFeedback(req,res);
      if(req.method==='POST'&&action==='feedback-status')return await T.markFeedback(req,res,bodyOf(req));
      return send(res,404,{error:'Not found'});
    }catch(e){return send(res,e.status||503,{error:e.message||'服务暂时不可用。'})}
  }
  if(req.method!=='GET') return send(res,405,{error:'Method not allowed'});
  try{
    const u=await user(req);
    const m=await memberFor(u,'id,email,full_name,phone,member_number,city,plan,payment_mode,subscription_status,current_period_end,cancel_at_period_end,wallet_pass_id,wallet_pass_url,stripe_customer_id');
    const active=!!m && m.subscription_status==='active' && Date.parse(m.current_period_end)>Date.now();
    let discountCode=null;
    if(m&&active){const codes=await db('member_discount_codes?member_id=eq.'+m.id+'&select=code,status&limit=1');discountCode=codes[0]&&codes[0].status==='active'?codes[0].code:null;
      // 有效会员还没有钱包卡（例如钱包服务开通前就入会）：打开会员中心时补发
      if(!m.wallet_pass_url&&walletConfigured()){try{const pass=await upsertWalletPass(m,discountCode);if(pass&&pass.url){m.wallet_pass_url=pass.url;await db('members?id=eq.'+m.id,{method:'PATCH',headers:{Prefer:'return=minimal'},body:JSON.stringify({wallet_pass_id:pass.id,wallet_pass_url:pass.url})});}}catch(err){console.error('[member-profile] wallet pass',err.message)}}
    }
    const member=m?{full_name:m.full_name,phone:m.phone,member_number:m.member_number,city:m.city,plan:m.plan,payment_mode:m.payment_mode,subscription_status:m.subscription_status,current_period_end:m.current_period_end,cancel_at_period_end:m.cancel_at_period_end,wallet_pass_url:m.wallet_pass_url,has_billing:!!m.stripe_customer_id&&m.payment_mode==='subscription'}:null;
    return send(res,200,{email:u.email||(m&&m.email)||'',phone:u.phone?'+'+String(u.phone).replace(/^\+/,''):'',needsEmail:!u.email&&!(m&&m.email),member,active,discountCode});
  }catch(e){return send(res,e.status||503,{error:e.message});}
};
