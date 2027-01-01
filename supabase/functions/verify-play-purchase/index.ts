import { createClient } from "npm:@supabase/supabase-js@2.121.0";
const corsHeaders = {"Access-Control-Allow-Origin":"*","Access-Control-Allow-Headers":"authorization, x-client-info, apikey, content-type","Access-Control-Allow-Methods":"POST, OPTIONS"};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {status,headers:{...corsHeaders,"Content-Type":"application/json"}});
const encoder = new TextEncoder();
const base64url = (value: Uint8Array) => btoa(String.fromCharCode(...value)).replace(/=/g,"").replace(/\+/g,"-").replace(/\//g,"_");
const bytesFromBase64 = (value: string) => Uint8Array.from(atob(value.replace(/-/g,"+").replace(/_/g,"/").padEnd(Math.ceil(value.length/4)*4,"=")), c=>c.charCodeAt(0));
async function getGoogleAccessToken(sa: Record<string,string>) {
 const now=Math.floor(Date.now()/1000);
 const header=base64url(encoder.encode(JSON.stringify({alg:"RS256",typ:"JWT"})));
 const claims=base64url(encoder.encode(JSON.stringify({iss:sa.client_email,scope:"https://www.googleapis.com/auth/androidpublisher",aud:"https://oauth2.googleapis.com/token",iat:now,exp:now+3600})));
 const unsigned=header+"."+claims;
 const pem=sa.private_key.replace(/-----BEGIN PRIVATE KEY-----|-----END PRIVATE KEY-----|\s/g,"");
 const key=await crypto.subtle.importKey("pkcs8",bytesFromBase64(pem),{name:"RSASSA-PKCS1-v1_5",hash:"SHA-256"},false,["sign"]);
 const signature=new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5",key,encoder.encode(unsigned)));
 const response=await fetch("https://oauth2.googleapis.com/token",{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded"},body:new URLSearchParams({grant_type:"urn:ietf:params:oauth:grant-type:jwt-bearer",assertion:unsigned+"."+base64url(signature)})});
 const data=await response.json(); if(!response.ok||!data.access_token)throw new Error("google_oauth_failed"); return String(data.access_token);
}
Deno.serve(async(req:Request)=>{
 if(req.method==="OPTIONS")return new Response("ok",{headers:corsHeaders});
 if(req.method!=="POST")return json({error:"method_not_allowed"},405);
 const auth=req.headers.get("Authorization"); if(!auth?.startsWith("Bearer "))return json({error:"unauthorized"},401);
 const url=Deno.env.get("SUPABASE_URL"), anon=Deno.env.get("SUPABASE_ANON_KEY"), service=Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
 const saText=Deno.env.get("GOOGLE_PLAY_SERVICE_ACCOUNT_JSON"), packageName=Deno.env.get("GOOGLE_PLAY_PACKAGE_NAME") || "com.supergoal.game";
 if(!url||!anon||!service)return json({error:"server_not_configured"},500);
 if(!saText||!packageName)return json({error:"google_play_not_configured"},503);
 const userClient=createClient(url,anon,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:{user},error:authError}=await userClient.auth.getUser(auth.slice(7));
 if(authError||!user)return json({error:"invalid_session"},401);
 let body:Record<string,unknown>; try{body=await req.json()}catch{return json({error:"invalid_json"},400)}
 const productId=body.product_id, token=body.purchase_token;
 if(typeof productId!=="string"||productId.length>100||typeof token!=="string"||token.length<20||token.length>8192)return json({error:"invalid_purchase_payload"},400);
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const {data:product,error:productError}=await admin.from("store_products").select("product_id,product_type,is_active").eq("product_id",productId).maybeSingle();
 if(productError)return json({error:"product_lookup_failed"},500);
 if(!product||!product.is_active)return json({error:"product_not_available"},409);
 try{
  const access=await getGoogleAccessToken(JSON.parse(saText));
  const api="https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"+encodeURIComponent(packageName)+"/purchases/productsv2/tokens/"+encodeURIComponent(token);
  const response=await fetch(api,{headers:{Authorization:"Bearer "+access}}), purchase=await response.json();
  if(!response.ok)return json({error:"google_purchase_verification_failed"},409);
  const items=Array.isArray(purchase.productLineItem)?purchase.productLineItem:[];
  const matching=items.some((item:Record<string,unknown>)=>item.productId===productId);
  const state=purchase.purchaseStateContext?.purchaseState;
  if(!matching||!["PURCHASED","PURCHASE_STATE_PURCHASED"].includes(String(state)))return json({error:"purchase_not_completed_or_product_mismatch"},409);
  const digest=new Uint8Array(await crypto.subtle.digest("SHA-256",encoder.encode(token)));
  const tokenHash=Array.from(digest).map(b=>b.toString(16).padStart(2,"0")).join("");
  const {data:transactionId,error:grantError}=await admin.rpc("apply_verified_purchase",{
   p_user_id:user.id,p_product_id:productId,p_purchase_token_sha256:tokenHash,
   p_platform_order_id:typeof purchase.orderId==="string"?purchase.orderId:null,
   p_purchased_at:purchase.purchaseCompletionTime||purchase.startTime||null,
   p_platform_metadata:{purchase_state:state,acknowledgement_state:purchase.acknowledgementState||null,product_id:productId}
  });
  if(grantError)return json({error:grantError.message.includes("purchase_token_already_assigned")?"purchase_already_linked_or_revoked":"purchase_grant_failed"},409);
  const ackUrl="https://androidpublisher.googleapis.com/androidpublisher/v3/applications/"+encodeURIComponent(packageName)+"/purchases/products/"+encodeURIComponent(productId)+"/tokens/"+encodeURIComponent(token)+":acknowledge";
  const ack=await fetch(ackUrl,{method:"POST",headers:{Authorization:"Bearer "+access,"Content-Type":"application/json"},body:"{}"});
  if(!ack.ok&&ack.status!==409)console.error("Google Play acknowledgement pending",ack.status);
  return json({ok:true,transaction_id:transactionId,acknowledged:ack.ok||ack.status===409});
 }catch(error){console.error("Play verification error:",error);return json({error:"purchase_verification_unavailable"},502)}
});
