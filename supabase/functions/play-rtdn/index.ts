import { createClient } from "npm:@supabase/supabase-js@2.121.0";
const encoder = new TextEncoder();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status,headers:{"Content-Type":"application/json"}});
const b64url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const fromB64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"=")),c=>c.charCodeAt(0));
async function getGoogleAccessToken(sa:Record<string,string>) {
 const now=Math.floor(Date.now()/1000);
 const h=b64url(encoder.encode(JSON.stringify({alg:"RS256",typ:"JWT"})));
 const p=b64url(encoder.encode(JSON.stringify({iss:sa.client_email,scope:"https://www.googleapis.com/auth/androidpublisher",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600})));
 const unsigned=h+"."+p;
 const pem=sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
 const key=await crypto.subtle.importKey("pkcs8",fromB64(pem),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const sig=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,encoder.encode(unsigned)));
 const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+b64url(sig)})});
 const data=await response.json(); if(!response.ok||!data.access_token)throw new Error("google_oauth_failed"); return String(data.access_token);
}
async function verifyPubSubToken(req:Request) {
 const audience=Deno.env.get("PLAY_PUBSUB_AUDIENCE")||"", email=Deno.env.get("PLAY_PUBSUB_SERVICE_ACCOUNT_EMAIL")||"";
 const header=req.headers.get("Authorization")||"";
 if(!audience||!email||!header.startsWith("Bearer "))return false;
 const response=await fetch("https://oauth2.googleapis.com/tokeninfo?id_token="+encodeURIComponent(header.slice(7)));
 if(!response.ok)return false;
 const claims=await response.json();
 return claims.aud===audience&&claims.email===email&&(claims.email_verified===true||claims.email_verified==="true")&&
   Number(claims.exp)>Math.floor(Date.now()/1000)&&["accounts.google.com","https://accounts.google.com"].includes(claims.iss);
}
Deno.serve(async(req:Request)=>{
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 try{
  if(!await verifyPubSubToken(req))return json({error:"unauthorized_pubsub_push"},401);
  const body=await req.json(), encoded=body?.message?.data;
  if(typeof encoded!=="string")return json({error:"invalid_pubsub_message"},400);
  const decoded=atob(encoded);
  const notification=JSON.parse(new TextDecoder().decode(Uint8Array.from(decoded,c=>c.charCodeAt(0))));
  if(notification.testNotification)return new Response("OK",{status:200});
  const oneTime=notification.oneTimeProductNotification, voided=notification.voidedPurchaseNotification;
  const oneTimeCanceled=oneTime&&Number(oneTime.notificationType)===2;
  const voidedOneTime=voided&&Number(voided.productType)===2;
  if(!oneTimeCanceled&&!voidedOneTime)return new Response("OK",{status:200});
  const purchaseToken=oneTime?.purchaseToken||voided?.purchaseToken;
  if(!purchaseToken)return json({error:"purchase_token_missing"},400);
  const packageName=Deno.env.get("GOOGLE_PLAY_PACKAGE_NAME")||"com.supergoal.game";
  const saText=Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON");
  const supabaseUrl=Deno.env.get("SUPABASE_URL"), serviceKey=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if(!saText||!supabaseUrl||!serviceKey)return json({error:"rtdn_not_configured"},503);
  if(notification.packageName!==packageName)return json({error:"package_name_mismatch"},400);
  const access=await getGoogleAccessToken(JSON.parse(saText));
  const now=Date.now(), start=Math.max(now-30*24*60*60*1000,Number(notification.eventTimeMillis||now)-24*60*60*1000);
  let pageToken="", confirmed=false;
  for(let page=0;page<10;page++){
   const params=new URLSearchParams({startTime:String(start),endTime:String(now),maxResults:"1000",type:"0"});
   if(pageToken)params.set("token",pageToken);
   const endpoint="https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"+encodeURIComponent(packageName)+"/purchases/voidedpurchases?"+params.toString();
   const response=await fetch(endpoint,{headers:{Authorization:"Bearer "+access}});
   const data=await response.json();
   if(!response.ok)return json({error:"google_voided_purchase_lookup_failed"},503);
   const matches=Array.isArray(data.voidedPurchases)?data.voidedPurchases:[];
   confirmed=matches.some((item:Record<string,unknown>)=>item.purchaseToken===purchaseToken&&(!voided?.orderId||item.orderId===voided.orderId));
   if(confirmed)break;
   pageToken=data.tokenPagination?.nextPageToken||"";
   if(!pageToken)break;
  }
  if(!confirmed)return json({error:"voided_purchase_not_yet_confirmed"},503);
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(purchaseToken)));
  const tokenHash=Array.from(digest).map(b=>b.toString(16).padStart(2,"0")).join("");
  const admin=createClient(supabaseUrl,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const {error}=await admin.rpc("revoke_verified_purchase",{
   p_purchase_token_sha256:tokenHash,p_reason:"google_play_voided_purchase",
   p_platform_metadata:{product_id:oneTime?.sku||null,order_id:voided?.orderId||null,event_time_millis:notification.eventTimeMillis||null}
  });
  if(error){console.error("Purchase revocation failed:",error);return json({error:"purchase_revocation_failed"},503)}
  return new Response("OK",{status:200});
 }catch(error){console.error("Play RTDN error:",error);return json({error:"rtdn_processing_failed"},503)}
});
