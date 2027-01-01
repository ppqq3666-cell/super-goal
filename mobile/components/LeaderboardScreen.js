import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../lib/supabase';

export default function LeaderboardScreen({ onClose }) {
  const [rows,setRows]=useState([]);
  const [loading,setLoading]=useState(true);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    (async()=>{
      const {data,error:err}=await supabase.from('player_stats')
        .select('user_id,rating,wins,matches_played,goals_for,profiles!player_stats_user_id_fkey(display_name,username,avatar_emoji)')
        .order('rating',{ascending:false}).order('wins',{ascending:false}).limit(50);
      if(!active)return;
      if(err)setError(err.message);else setRows(data||[]);
      setLoading(false);
    })();
    return()=>{active=false};
  },[]);
  return <View style={styles.root}>
    <Text style={styles.logo}>SUPER GOAL</Text>
    <Text style={styles.title}>🏆 المتصدرون</Text>
    {loading?<ActivityIndicator size="large" color="#ffd23a" style={{marginTop:30}}/>:
      error?<Text style={styles.error}>{error}</Text>:
      <ScrollView style={{marginTop:16}}>
        {rows.length===0?<Text style={styles.empty}>لا يوجد لاعبون بعد. كن أول المتصدرين!</Text>:
          rows.map((r,i)=><View key={r.user_id} style={styles.row}>
            <Text style={styles.rank}>{i+1}</Text>
            <Text style={styles.avatar}>{r.profiles?.avatar_emoji||'⚽'}</Text>
            <View style={{flex:1}}>
              <Text style={styles.name}>{r.profiles?.display_name||'لاعب'}</Text>
              <Text style={styles.handle}>@{r.profiles?.username||'player'}</Text>
            </View>
            <View style={{alignItems:'flex-end'}}>
              <Text style={styles.rating}>{r.rating} نقطة</Text>
              <Text style={styles.meta}>{r.wins} فوز · {r.matches_played} مباراة</Text>
            </View>
          </View>)}
      </ScrollView>}
    <TouchableOpacity style={styles.button} onPress={onClose}><Text style={styles.buttonText}>رجوع</Text></TouchableOpacity>
  </View>;
}
const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:'#080d2b',padding:20,paddingTop:48},
 logo:{fontSize:26,fontWeight:'900',fontStyle:'italic',color:'#ffd23a',textAlign:'center'},
 title:{fontSize:24,fontWeight:'900',color:'#fff',textAlign:'center',marginTop:10},
 row:{flexDirection:'row',alignItems:'center',gap:10,backgroundColor:'#17245e',borderRadius:13,padding:11,marginBottom:8},
 rank:{color:'#ffd23a',fontSize:17,fontWeight:'900',width:25,textAlign:'center'},
 avatar:{fontSize:28},name:{color:'#fff',fontWeight:'900',fontSize:15},handle:{color:'#aebcff',fontSize:11,marginTop:3},
 rating:{color:'#ffd23a',fontWeight:'900'},meta:{color:'#b9c5ff',fontSize:10,marginTop:3},
 empty:{color:'#c4ceff',textAlign:'center',marginTop:30},error:{color:'#ff9eaa',textAlign:'center',marginTop:25},
 button:{backgroundColor:'#293b86',padding:14,borderRadius:12,alignItems:'center',marginTop:14},
 buttonText:{color:'#fff',fontWeight:'900'}
});
