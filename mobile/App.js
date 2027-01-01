import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Alert, AppState, BackHandler, Modal, StatusBar, StyleSheet, Text, View,
} from 'react-native';
import { WebView } from 'react-native-webview';
import { supabase } from './lib/supabase';
import AuthScreen from './components/AuthScreen';
import AccountScreen from './components/AccountScreen';
import LeaderboardScreen from './components/LeaderboardScreen';
import MatchHistoryScreen from './components/MatchHistoryScreen';
import { GAME_HTML } from './gameHtml';

function makeGameHtml(profile) {
  const bootstrap = [
    "try {",
    "const key = 'supergoal_v1';",
    "const current = JSON.parse(localStorage.getItem(key) || '{}');",
    "current.profile = { name: " + JSON.stringify(profile.display_name || 'لاعب') + ", avatar: " + JSON.stringify(profile.avatar_emoji || '⚽') + ", complete: true };",
    "localStorage.setItem(key, JSON.stringify(current));",
    "} catch (_) {}",
    "window.__SG_AUTH_USER_ID = " + JSON.stringify(profile.id) + ";",
  ].join("\n");
  return GAME_HTML.replace("<script>\n'use strict';", "<script>\n'use strict';\n" + bootstrap);
}

export default function App() {
  const webView = useRef(null);
  const [session,setSession]=useState(null);
  const [profile,setProfile]=useState(null);
  const [loading,setLoading]=useState(true);
  const [accountOpen,setAccountOpen]=useState(false);
  const [leaderboardOpen,setLeaderboardOpen]=useState(false);
  const [historyOpen,setHistoryOpen]=useState(false);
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
        setProfile(null);setAccountOpen(false);setLeaderboardOpen(false);setHistoryOpen(false);
      }
    });
    const appState=AppState.addEventListener('change',(state)=>{
      if(state==='active')supabase.auth.startAutoRefresh();
      else supabase.auth.stopAutoRefresh();
    });
    return()=>{alive=false;subscription.unsubscribe();appState.remove()};
  },[loadProfile]);

  const html=useMemo(()=>profile?makeGameHtml(profile):'', [profile?.id]);

  const onMessage=useCallback(async(event)=>{
    let message;
    try{message=JSON.parse(event.nativeEvent.data)}catch(_){return}
    if(message.type==='profile-edit'){setAccountOpen(true);return}
    if(message.type==='leaderboard'){setLeaderboardOpen(true);return}
    if(message.type==='match-result'){
      try{
        const {error}=await supabase.functions.invoke('record-match',{body:{
          idempotency_key:message.idempotency_key,mode:message.mode,
          player_score:message.player_score,opponent_score:message.opponent_score,
        }});
        if(error)Alert.alert('حفظ نتيجة المباراة','تعذر حفظ النتيجة على الحساب: '+error.message);
      }catch(error){Alert.alert('حفظ نتيجة المباراة',error.message||'تحقق من اتصال الإنترنت.');}
    }
  },[]);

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

  const onBack=useCallback(()=>{
    if(historyOpen){setHistoryOpen(false);return true}
    if(leaderboardOpen){setLeaderboardOpen(false);return true}
    if(accountOpen){setAccountOpen(false);return true}
    return false;
  },[accountOpen,leaderboardOpen,historyOpen]);
  useEffect(()=>{
    const sub=BackHandler.addEventListener('hardwareBackPress',onBack);
    return()=>sub.remove();
  },[onBack]);

  if(loading)return <View style={styles.center}><StatusBar hidden/><ActivityIndicator size="large" color="#ffd23a"/><Text style={styles.loadingText}>جارٍ التحقق من حسابك...</Text></View>;
  if(!session)return <><StatusBar hidden/><AuthScreen/></>;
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
        webView.current?.injectJavaScript('window.SG_SYNC_PROFILE && window.SG_SYNC_PROFILE('+payload+'); true;');
      }}
    />
    {webLoading&&<View style={styles.loadingOverlay}><ActivityIndicator size="large" color="#ffd23a"/><Text style={styles.loadingText}>جاري تجهيز SUPER GOAL...</Text></View>}
    <Modal visible={accountOpen} animationType="slide" onRequestClose={()=>setAccountOpen(false)}>
      <AccountScreen user={session.user} profile={profile} onClose={()=>setAccountOpen(false)}
        onSaved={onProfileSaved} onSignOut={signOut} onLeaderboard={()=>{setAccountOpen(false);setLeaderboardOpen(true)}} onHistory={()=>{setAccountOpen(false);setHistoryOpen(true)}}/>
    </Modal>
    <Modal visible={leaderboardOpen} animationType="slide" onRequestClose={()=>setLeaderboardOpen(false)}>
      <LeaderboardScreen onClose={()=>setLeaderboardOpen(false)}/>
    </Modal>
    <Modal visible={historyOpen} animationType="slide" onRequestClose={()=>setHistoryOpen(false)}>
      <MatchHistoryScreen userId={session.user.id} onClose={()=>setHistoryOpen(false)}/>
    </Modal>
  </View>;
}

const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:'#080d2b'},webview:{flex:1,backgroundColor:'#080d2b'},
 center:{flex:1,backgroundColor:'#080d2b',alignItems:'center',justifyContent:'center'},
 loadingText:{color:'#fff',marginTop:14,fontSize:15,fontWeight:'700'},
 loadingOverlay:{...StyleSheet.absoluteFillObject,backgroundColor:'#080d2bcc',alignItems:'center',justifyContent:'center'}
});
