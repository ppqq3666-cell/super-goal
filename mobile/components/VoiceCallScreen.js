import React,{useEffect,useRef,useState} from 'react';
import {ActivityIndicator,Alert,PermissionsAndroid,Platform,StyleSheet,Text,TouchableOpacity,View} from 'react-native';
import {AudioSession,registerGlobals} from '@livekit/react-native';
import {Room,RoomEvent} from 'livekit-client';
import {supabase} from '../lib/supabase';
registerGlobals();
export default function VoiceCallScreen({inviteId,onClose}){
 const roomRef=useRef(null);
 const [state,setState]=useState('connecting'),[muted,setMuted]=useState(false),[peer,setPeer]=useState(false),[error,setError]=useState('');
 useEffect(()=>{
  let active=true;
  const start=async()=>{
   try{
    if(Platform.OS==='android'){
     const granted=await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO,{title:'إذن المايك',message:'نحتاج المايك حتى تتحدث مع خصمك أثناء المباراة.',buttonPositive:'سماح',buttonNegative:'إلغاء'});
     if(granted!==PermissionsAndroid.RESULTS.GRANTED)throw new Error('لم تسمح باستخدام المايك.');
    }
    const {data,error}=await supabase.functions.invoke('livekit-token',{body:{invite_id:inviteId}});
    if(error)throw error;
    if(!data?.server_url||!data?.participant_token)throw new Error(data?.error||'خدمة الصوت غير مهيأة.');
    await AudioSession.startAudioSession();
    const room=new Room();roomRef.current=room;
    room.on(RoomEvent.ParticipantConnected,()=>{if(active)setPeer(true)});
    room.on(RoomEvent.ParticipantDisconnected,()=>{if(active)setPeer(false)});
    room.on(RoomEvent.Disconnected,()=>{if(active)setState('disconnected')});
    await room.connect(data.server_url,data.participant_token);
    await room.localParticipant.setMicrophoneEnabled(true);
    if(active)setState('connected');
    setPeer(room.remoteParticipants.size>0);
   }catch(e){if(active){setError(e.message||'تعذر الاتصال الصوتي');setState('error')}}
  };
  start();
  return()=>{active=false;const room=roomRef.current;roomRef.current=null;if(room)room.disconnect();AudioSession.stopAudioSession().catch(()=>{});};
 },[inviteId]);
 const toggle=async()=>{const room=roomRef.current;if(!room)return;try{await room.localParticipant.setMicrophoneEnabled(muted);setMuted(!muted)}catch(e){Alert.alert('المايك',e.message)}};
 const leave=async()=>{const room=roomRef.current;roomRef.current=null;if(room)await room.disconnect();await AudioSession.stopAudioSession();onClose?.()};
 return <View style={s.root}><Text style={s.title}>مكالمة المباراة</Text><Text style={s.status}>{state==='connecting'?'جارٍ الاتصال...':state==='connected'?(peer?'خصمك متصل':'متصل — بانتظار الخصم'):state==='error'?'تعذر الاتصال':'انقطع الاتصال'}</Text>{state==='connecting'&&<ActivityIndicator color="#ffd23a" size="large"/>}{state==='error'&&<Text style={s.error}>{error}</Text>}<View style={s.row}>{state==='connected'&&<TouchableOpacity style={[s.button,muted&&s.muted]} onPress={toggle}><Text style={s.buttonText}>{muted?'تشغيل المايك':'كتم المايك'}</Text></TouchableOpacity>}<TouchableOpacity style={[s.button,s.end]} onPress={leave}><Text style={s.buttonText}>إنهاء الاتصال</Text></TouchableOpacity></View><Text style={s.note}>الصوت خاص بغرفة المباراة. لا تشارك معلوماتك الشخصية.</Text></View>;
}
const s=StyleSheet.create({root:{flex:1,backgroundColor:'#080d2b',alignItems:'center',justifyContent:'center',padding:24},title:{fontSize:25,color:'#ffd23a',fontWeight:'900',marginBottom:20},status:{fontSize:17,color:'#fff',marginBottom:24},error:{color:'#ff9eaa',textAlign:'center',marginBottom:20},row:{flexDirection:'row',gap:12,marginTop:12},button:{padding:15,borderRadius:13,backgroundColor:'#6046c7'},muted:{backgroundColor:'#8b5a20'},end:{backgroundColor:'#a72e4b'},buttonText:{color:'#fff',fontWeight:'900'},note:{color:'#9eaddd',fontSize:12,textAlign:'center',marginTop:24}});
