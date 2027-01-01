import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';

const MODE={bot:'روبوت',cup:'الكأس',online:'أونلاين'};
const RESULT={win:'فوز',loss:'خسارة',draw:'تعادل'};
export default function MatchHistoryScreen({userId,onClose}){
  const [rows,setRows]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    (async()=>{
      const {data,error:err}=await supabase.from('matches')
        .select('id,mode,player_score,opponent_score,result,created_at')
        .or('player_id.eq.'+userId+',opponent_id.eq.'+userId)
        .order('created_at',{ascending:false}).limit(50);
      if(!active)return;
      if(err)setError(err.message);else setRows(data||[]);
      setLoading(false);
    })();
    return()=>{active=false};
  },[userId]);
  return <View style={styles.root}>
    <Text style={styles.logo}>SUPER GOAL</Text>
    <Text style={styles.title}>📜 سجل المباريات</Text>
    {loading?<ActivityIndicator size="large" color="#ffd23a" style={{marginTop:30}}/>:
      error?<Text style={styles.error}>{error}</Text>:
      <ScrollView style={{marginTop:16}}>
        {rows.length===0?<Text style={styles.empty}>بعدك ما لعبت مباراة محفوظة. ابدأ أول تحدّي!</Text>:
          rows.map((r)=> <View key={r.id} style={styles.row}>
            <View style={{flex:1}}>
              <Text style={styles.mode}>{MODE[r.mode]||r.mode} · {RESULT[r.result]||r.result}</Text>
              <Text style={styles.date}>{new Date(r.created_at).toLocaleString('ar-IQ')}</Text>
            </View>
            <Text style={styles.score}>{r.player_score} - {r.opponent_score}</Text>
          </View>)}
      </ScrollView>}
    <TouchableOpacity style={styles.button} onPress={onClose}><Text style={styles.buttonText}>رجوع</Text></TouchableOpacity>
  </View>;
}
const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:'#080d2b',padding:20,paddingTop:48},
 logo:{fontSize:26,fontWeight:'900',fontStyle:'italic',color:'#ffd23a',textAlign:'center'},
 title:{fontSize:24,fontWeight:'900',color:'#fff',textAlign:'center',marginTop:10},
 row:{flexDirection:'row',alignItems:'center',gap:12,backgroundColor:'#17245e',borderRadius:13,padding:13,marginBottom:8},
 mode:{color:'#fff',fontWeight:'900',fontSize:15},date:{color:'#aebcff',fontSize:11,marginTop:5},
 score:{color:'#ffd23a',fontSize:22,fontWeight:'900',direction:'ltr'},
 empty:{color:'#c4ceff',textAlign:'center',marginTop:30},error:{color:'#ff9eaa',textAlign:'center',marginTop:25},
 button:{backgroundColor:'#293b86',padding:14,borderRadius:12,alignItems:'center',marginTop:14},
 buttonText:{color:'#fff',fontWeight:'900'}
});
