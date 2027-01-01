import { registerGlobals } from '@livekit/react-native';
registerGlobals();
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Modal, StatusBar, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { supabase } from './lib/supabase';
import AuthScreen from './components/AuthScreen';
import AccountScreen from './components/AccountScreen';
import LeaderboardScreen from './components/LeaderboardScreen';
import MatchHistoryScreen from './components/MatchHistoryScreen';
import FriendsScreen from './components/FriendsScreen';
import ChatScreen from './components/ChatScreen';
import VoiceCallScreen from './components/VoiceCallScreen';
import MonetizationScreen from './components/MonetizationScreen';
import { GAME_HTML } from './gameHtml';

function makeGameHtml(profile, cloudSave, ownedProducts) {
  const bootstrap = [
    "try {",
    "const key = 'supergoal_v1';",
    "const ownerKey = 'supergoal_owner';",
    "const owner = localStorage.getItem(ownerKey);",
    "if (owner !== " + JSON.stringify(profile.id) + ") { localStorage.removeItem(key); localStorage.setItem(ownerKey, " + JSON.stringify(profile.id) + "); }",
    "const current = JSON.parse(localStorage.getItem(key) || '{}');",
    "const cloud = " + JSON.stringify(cloudSave || null) + ";",
    "if (cloud && typeof cloud === 'object') Object.assign(current, cloud);",
    "current.profile = { name: " + JSON.stringify(profile.display_name || 'لاعب') + ", avatar: " + JSON.stringify(profile.avatar_emoji || '⚽') + ", complete: true };",
    "current.ownedProducts = " + JSON.stringify(ownedProducts || []) + ";",
    "localStorage.setItem(key, JSON.stringify(current));",
    "} catch (_) {}",
    "window.__SG_AUTH_USER_ID = " + JSON.stringify(profile.id) + ";",
  ].join("\n");
  return GAME_HTML.replace("<script>\n'use strict';", "<script>\n'use strict';\n" + bootstrap);
}

export default function App() {
  const webView = useRef(null);
  const [session,setSession]=useState(null);\n  const [guestMode,setGuestMode]=useState(false);
  const [profile,setProfile]=useState(null);
  const [cloudSave,setCloudSave]=useState(null);
  const [ownedProducts,setOwnedProducts]=useState([]);
  const ownedProductsRef=useRef([]);
  const roomSession=useRef('');
  const roomChannel=useRef(null);
  const roomReady=useRef(false);
  const roomPeers=useRef({});
  const saveTimer=useRef(null);
  if(!roomSession.current)roomSession.current='sg-'+Math.random().toString(36).slice(2)+Date.now().toString(36);
  const [loading,setLoading]=useState(true);
  const [accountOpen,setAccountOpen]=useState(false);
  const [leaderboardOpen,setLeaderboardOpen]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(false);
  const [friendsOpen,setFriendsOpen]=useState(false);
  const [chatOpen,setChatOpen]=useState(false);
  const [voiceOpen,setVoiceOpen]=useState(false);
  const [voiceInviteId,setVoiceInviteId]=useState(null);
  const [storeOpen,setStoreOpen]=useState(false);
  const [webLoading,setWebLoading]=useState(true);

  const loadProfile=useCallback(async(user)=>{
    if(!user)return;
    let {data,error}=await supabase.from('profiles')
      .select('id,username,display_name,avatar_emoji,avatar_url')
      .eq('id',user.id).maybeSingle();
    if(error)throw error;
    if(!data){
      const username='player_'+user.id.replace(/-/g,'').slice(0,8);
      const result=await supabase.from('profiles').upsert({
        id:user.id,username,display_name:user.user_metadata?.display_name||'لاعب',avatar_emoji:'⚽'
      }).select('id,username,display_name,avatar_emoji,avatar_url').single();
      if(result.error)throw result.error;
      data=result.data;
    }
    const saved=await supabase.from('player_saves').select('save_data').eq('user_id',user.id).maybeSingle();
    if(saved.error)throw saved.error;
    setCloudSave(saved.data?.save_data||null);
    const [inventory,entitlements]=await Promise.all([
      supabase.from('player_inventory').select('product_id').eq('user_id',user.id),
      supabase.from('player_entitlements').select('product_id').eq('user_id',user.id).eq('is_active',true),
    ]);
    if(inventory.error)throw inventory.error;
    if(entitlements.error)throw entitlements.error;
    const owned=[...new Set([...(inventory.data||[]).map(x=>x.product_id),...(entitlements.data||[]).map(x=>x.product_id)])].sort();
    ownedProductsRef.current=owned;
    setOwnedProducts(owned);
    setProfile(data);
  },[]);

  useEffect(()=>{
    let alive=true;
    if(AppState.currentState==='active')supabase.auth.startAutoRefresh();
    supabase.auth.getSession().then(async({data,error})=>{
      if(!alive)return;
      if(error)Alert.alert('جلسة الدخول',error.message);
      setSession(data?.session||null);
      if(data?.session){try{await loadProfile(data.session.user)}catch(e){Alert.alert('ملف اللاعب',e.message)}}
      if(alive)setLoading(false);
    });
    const {data:{subscription}}=supabase.auth.onAuthStateChange((_event,nextSession)=>{
      setSession(nextSession||null);
      if(nextSession){
        setTimeout(()=>loadProfile(nextSession.user).catch(e=>Alert.alert('ملف اللاعب',e.message)),0);
      }else{
        setProfile(null);setCloudSave(null);ownedProductsRef.current=[];setOwnedProducts([]);if(saveTimer.current)clearTimeout(saveTimer.current);
        setAccountOpen(false);setLeaderboardOpen(false);setHistoryOpen(false);setFriendsOpen(false);setStoreOpen(false);setChatOpen(false);setVoiceOpen(false);setVoiceInviteId(null);
      }
    });
    const appState=AppState.addEventListener('change',(state)=>{
      if(state==='active')supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    });
    return()=>{alive=false;subscription.unsubscribe();appState.remove()};
  },[loadProfile]);

  const html=useMemo(()=>profile?makeGameHtml(profile,cloudSave,ownedProducts):'', [profile?.id,cloudSave,ownedProducts]);

  useEffect(()=>{
    if(!session?.user?.id||!profile?.id)return;
    let active=true;
    const id=roomSession.current;
    const channel=supabase.channel('supergoal-lobby-v1',{config:{private:true,presence:{key:id},broadcast:{self:false}}});
    roomChannel.current=channel;
    roomReady.current=false;
    const publish=()=>{
      if(!active)return;
      const state=channel.presenceState();
      const connected=new Set();
      for(const entries of Object.values(state)){
        for(const entry of entries||[]){
          const peer=entry.peer;
          if(!peer)continue;
          connected.add(peer);
          roomPeers.current[peer]={...(roomPeers.current[peer]||{}),...entry};
        }
      }
      Object.keys(roomPeers.current).forEach(peer=>{if(peer!==id&&!connected.has(peer))delete roomPeers.current[peer]});
      const list=Object.entries(roomPeers.current).map(([peer,presence])=>({peer,presence}));
      webView.current?.injectJavaScript('window.__SG_ROOM_UPDATE && window.__SG_ROOM_UPDATE('+JSON.stringify(list)+','+JSON.stringify(roomReady.current)+','+JSON.stringify(id)+'); true;');
    };
    channel.on('presence',{event:'sync'},publish)
      .on('postgres_changes',{event:'INSERT',schema:'public',table:'game_invites',filter:'invitee_id=eq.'+session.user.id},({new:invite})=>{
        if(!invite||invite.status!=='pending'||new Date(invite.expires_at).getTime()<Date.now())return;
        Alert.alert('دعوة مباراة ⚽','صديقك يدعوك للعب أونلاين. تريد قبول الدعوة؟',[
          {text:'رفض',style:'cancel',onPress:()=>{supabase.from('game_invites').update({status:'declined'}).eq('id',invite.id).then(()=>{});}},
          {text:'قبول واللعب',onPress:async()=>{
            const {error}=await supabase.from('game_invites').update({status:'accepted'}).eq('id',invite.id);
            if(error){Alert.alert('الدعوة',error.message);return;}
            let peerEntry=null;
            for(let attempt=0;attempt<12&&!peerEntry;attempt++){
              peerEntry=Object.entries(roomPeers.current).find(([,presence])=>presence.userId===invite.inviter_id);
              if(!peerEntry)await new Promise(resolve=>setTimeout(resolve,500));
            }
            if(peerEntry){
              const peer=peerEntry[0];
              webView.current?.injectJavaScript('window.SG_JOIN_FRIEND_ROOM && window.SG_JOIN_FRIEND_ROOM('+JSON.stringify(peer)+'); true;');
              setFriendsOpen(false);
            }else Alert.alert('الغرفة','قبلت الدعوة، لكن غرفة صديقك غير متاحة الآن. اطلب منه إرسال دعوة جديدة.');
          }}
        ]);
      })
      .on('broadcast',{event:'sg-state'},({payload})=>{
        if(!payload?.peer||payload.peer===id)return;
        roomPeers.current[payload.peer]={...(roomPeers.current[payload.peer]||{}),...(payload.presence||{})};
        publish();
      })
      .subscribe(async status=>{
        if(status==='SUBSCRIBED'){
          roomReady.current=true;
          await channel.track({peer:id,userId:session.user.id,name:profile.display_name||'لاعب',avatar:profile.avatar_emoji||'⚽'});
          publish();
        }else if(status==='CHANNEL_ERROR'||status==='TIMED_OUT'||status==='CLOSED'){
          roomReady.current=false;
          webView.current?.injectJavaScript('window.__SG_ROOM_UPDATE && window.__SG_ROOM_UPDATE([],false,'+JSON.stringify(id)+'); true;');
        }
      });
    return()=>{active=false;roomReady.current=false;if(roomChannel.current===channel)roomChannel.current=null;supabase.removeChannel(channel);roomPeers.current={};};
  },[session?.user?.id,profile?.id,profile?.display_name,profile?.avatar_emoji]);

  const onMessage=useCallback(async(event)=>{
    let message;
    try{message=JSON.parse(event.nativeEvent.data)}catch(_){return}
    if(message.type==='voice-match'&&typeof message.invite_id==='string'){setVoiceInviteId(message.invite_id);setVoiceOpen(true);return;}
    if(message.type==='profile-edit'){if(guestMode){Alert.alert('حساب اللاعب','سجّل الدخول للوصول إلى إعدادات الحساب.');return;}setAccountOpen(true);return}
    if(message.type==='store'){if(guestMode){Alert.alert('المتجر','تحتاج إلى تسجيل الدخول حتى تُحفظ مشترياتك.');return;}setStoreOpen(true);return}
    if(message.type==='room-presence'){
      const patch=message.presence||{};
      const id=roomSession.current;
      roomPeers.current[id]={...(roomPeers.current[id]||{}),...patch};
      webView.current?.injectJavaScript('window.__SG_ROOM_UPDATE && window.__SG_ROOM_UPDATE('+JSON.stringify(Object.entries(roomPeers.current).map(([peer,presence])=>({peer,presence})))+','+JSON.stringify(roomReady.current)+','+JSON.stringify(id)+'); true;');
      const channel=roomChannel.current;
      if(channel&&roomReady.current)channel.send({type:'broadcast',event:'sg-state',payload:{peer:id,presence:patch}}).catch(()=>{});
      return;
    }
    if(message.type==='save-sync'&&message.save&&typeof message.save==='object'){\n      if(guestMode)return;
      if(saveTimer.current)clearTimeout(saveTimer.current);
      const saveData=message.save;
      saveTimer.current=setTimeout(async()=>{
        const {error}=await supabase.from('player_saves').upsert({user_id:session.user.id,save_data:saveData,updated_at:new Date().toISOString()},{onConflict:'user_id'});
        if(error)Alert.alert('حفظ التقدم',error.message);
      },1000);
      return;
    }
    if(message.type==='leaderboard'){if(guestMode){Alert.alert('لوحة المتصدرين','سجّل الدخول حتى يظهر اسمك في لوحة المتصدرين.');return;}setLeaderboardOpen(true);return}
    if(message.type==='match-result'){\n      if(guestMode)return;
      try{
        const {error}=await supabase.functions.invoke('record-match',{body:{
          idempotency_key:message.idempotency_key,mode:message.mode,
          player_score:message.player_score,opponent_score:message.opponent_score,
        }});
        if(error)Alert.alert('حفظ نتيجة المباراة','تعذر حفظ النتيجة على الحساب: '+error.message);
      }catch(error){Alert.alert('حفظ نتيجة المباراة',error.message||'تحقق من اتصال الإنترنت.');}
    }
  },[session?.user?.id,guestMode]);

  const onProfileSaved=(next)=>{
    setProfile(next);
    setAccountOpen(false);
    const payload=JSON.stringify({display_name:next.display_name,avatar_emoji:next.avatar_emoji});
    webView.current?.injectJavaScript('window.SG_SYNC_PROFILE && window.SG_SYNC_PROFILE('+payload+'); true;');
  };

  const signOut=async()=>{
    const {error}=await supabase.auth.signOut();
    if(error)Alert.alert('تسجيل الخروج',error.message);
  };

  const syncOwnedProducts=useCallback((products)=>{
    const normalized=[...new Set(products||[])].sort();
    const previous=ownedProductsRef.current;
    if(previous.length===normalized.length&&previous.every((item,index)=>item===normalized[index]))return;
    ownedProductsRef.current=normalized;
    setOwnedProducts(normalized);
    webView.current?.injectJavaScript('window.SG_SYNC_OWNED_PRODUCTS && window.SG_SYNC_OWNED_PRODUCTS('+JSON.stringify(normalized)+'); true;');
  },[]);

  const onBack=useCallback(()=>{
    if(storeOpen){setStoreOpen(false);return true}
    if(voiceOpen){setVoiceOpen(false);return true}
    if(chatOpen){setChatOpen(false);return true}
    if(friendsOpen){setFriendsOpen(false);return true}
    if(historyOpen){setHistoryOpen(false);return true}
    if(leaderboardOpen){setLeaderboardOpen(false);return true}
    if(accountOpen){setAccountOpen(false);return true}
    return false;
  },[accountOpen,leaderboardOpen,historyOpen,friendsOpen,storeOpen,chatOpen,voiceOpen]);
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',onBack);
    return()=>sub.remove();
  },[onBack]);

  if(loading)return <View style={styles.center}><StatusBar hidden/><ActivityIndicator size="large" color="#ffd23a"/><Text style={styles.loadingText}>جارٍ التحقق من حسابك...</Text></View>;
  if(!session&&!guestMode)return <><StatusBar hidden/><AuthScreen onGuest={()=>{setGuestMode(true);setProfile({id:'guest-local',username:'guest',display_name:'ضيف',avatar_emoji:'⚽'});setCloudSave(null);setOwnedProducts([]);ownedProductsRef.current=[];}}/></>;
  if(!profile)return <View style={styles.center}><ActivityIndicator size="large" color="#ffd23a"/><Text style={styles.loadingText}>جارٍ تحميل ملف اللاعب...</Text></View>;

  return <View style={styles.root}>
    <StatusBar hidden/>
    <WebView ref={webView} source={{html,baseUrl:'https://supergoal.local'}}
      style={styles.webview} originWhitelist={['*']} javaScriptEnabled domStorageEnabled
      allowFileAccess mixedContentMode="never" setSupportMultipleWindows={false}
      allowsInlineMediaPlayback mediaPlaybackRequiresUserAction={false}
      overScrollMode="never" bounces={false} scrollEnabled={false}
      onMessage={onMessage} onLoadStart={()=>setWebLoading(true)} onLoadEnd={()=>{
        setWebLoading(false);
        const payload=JSON.stringify({display_name:profile.display_name,avatar_emoji:profile.avatar_emoji});
        const peers=JSON.stringify(Object.entries(roomPeers.current).map(([peer,presence])=>({peer,presence})));
        webView.current?.injectJavaScript('window.SG_SYNC_PROFILE && window.SG_SYNC_PROFILE('+payload+'); window.__SG_ROOM_UPDATE && window.__SG_ROOM_UPDATE('+peers+','+JSON.stringify(roomReady.current)+','+JSON.stringify(roomSession.current)+'); window.SG_SYNC_OWNED_PRODUCTS && window.SG_SYNC_OWNED_PRODUCTS('+JSON.stringify(ownedProducts)+'); true;');
      }}
    />
    {session&&!chatOpen&&!webLoading&&<TouchableOpacity onPress={()=>setChatOpen(true)} style={styles.chatFab}><Text style={styles.chatFabText}>💬 الدردشة</Text></TouchableOpacity>}
    {webLoading&&<View style={styles.loadingOverlay}><ActivityIndicator size="large" color="#ffd23a"/><Text style={styles.loadingText}>جاري تجهيز SUPER GOAL...</Text></View>}
    {session&&<Modal visible={accountOpen} animationType="slide" onRequestClose={()=>setAccountOpen(false)}>
      <AccountScreen user={session.user} profile={profile} onClose={()=>setAccountOpen(false)}
        onSaved={onProfileSaved} onSignOut={signOut} onLeaderboard={()=>{setAccountOpen(false);setLeaderboardOpen(true)}} onHistory={()=>{setAccountOpen(false);setHistoryOpen(true)}} onFriends={()=>{setAccountOpen(false);setFriendsOpen(true)}} onStore={()=>{setAccountOpen(false);setStoreOpen(true)}}/>
    </Modal>}
    {session&&<Modal visible={leaderboardOpen} animationType="slide" onRequestClose={()=>setLeaderboardOpen(false)}>
      <LeaderboardScreen onClose={()=>setLeaderboardOpen(false)}/>
    </Modal>}
    {session&&<Modal visible={historyOpen} animationType="slide" onRequestClose={()=>setHistoryOpen(false)}>
      <MatchHistoryScreen userId={session.user.id} onClose={()=>setHistoryOpen(false)}/>
    </Modal>}
    {session&&<Modal visible={friendsOpen} animationType="slide" onRequestClose={()=>setFriendsOpen(false)}>
      <FriendsScreen userId={session.user.id} onClose={()=>setFriendsOpen(false)} onInvite={async(friend)=>{
        const {data,error}=await supabase.from('game_invites').insert({inviter_id:session.user.id,invitee_id:friend.id}).select('id').single();
        if(error){Alert.alert('دعوة اللعب',error.message);return;}
        webView.current?.injectJavaScript('window.SG_CREATE_FRIEND_ROOM && window.SG_CREATE_FRIEND_ROOM('+JSON.stringify(friend.id)+'); true;');
        Alert.alert('تم إرسال الدعوة','أرسلنا دعوة إلى '+(friend.display_name||'صديقك')+'. سيبدأ اللعب عند قبولها.');
      }}/>
    </Modal>}
    {session&&<Modal visible={voiceOpen} animationType="fade" onRequestClose={()=>setVoiceOpen(false)}>
      {voiceInviteId&&<VoiceCallScreen inviteId={voiceInviteId} onClose={()=>{setVoiceOpen(false);setVoiceInviteId(null);}}/>}
    </Modal>}
    {session&&<Modal visible={chatOpen} animationType="slide" onRequestClose={()=>setChatOpen(false)}>
      <ChatScreen userId={session.user.id} onClose={()=>setChatOpen(false)}/>
    </Modal>}
    {session&&<Modal visible={storeOpen} animationType="slide" onRequestClose={()=>setStoreOpen(false)}>
      <MonetizationScreen user={session.user} initialOwnedProducts={ownedProducts} onInventoryChanged={syncOwnedProducts} onClose={()=>setStoreOpen(false)}/>
    </Modal>}
  </View>;
}

const styles=StyleSheet.create({
 chatFab:{position:'absolute',bottom:22,right:16,backgroundColor:'#6846d1',paddingHorizontal:18,paddingVertical:13,borderRadius:24,borderWidth:1,borderColor:'#ffd23a',elevation:8},chatFabText:{color:'#fff',fontWeight:'900',fontSize:15},
 root:{flex:1,backgroundColor:'#080d2b'},webview:{flex:1,backgroundColor:'#080d2b'},
 center:{flex:1,backgroundColor:'#080d2b',alignItems:'center',justifyContent:'center'},
 loadingText:{color:'#fff',marginTop:14,fontSize:15,fontWeight:'700'},
 loadingOverlay:{...StyleSheet.absoluteFillObject,backgroundColor:'#080d2bcc',alignItems:'center',justifyContent:'center'}
});
