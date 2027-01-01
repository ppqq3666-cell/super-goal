import React, { useState } from 'react';
import {
  ActivityIndicator, Alert, ScrollView, StyleSheet, Text, TextInput,
  TouchableOpacity, View,
} from 'react-native';
import { supabase } from '../lib/supabase';

const AVATARS = ['⚽','🦅','🐯','🤖','🥷','👑','🌟','🔥','🐼','🦊','🐉','🚀'];

export default function AccountScreen({ user, profile, onClose, onSaved, onSignOut, onLeaderboard, onHistory, onFriends, onStore }) {
  const [displayName, setDisplayName] = useState(profile?.display_name || '');
  const [username, setUsername] = useState(profile?.username || '');
  const [avatar, setAvatar] = useState(profile?.avatar_emoji || '⚽');
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const name = displayName.trim();
    const handle = username.trim().toLowerCase();
    if (name.length < 2 || name.length > 24) return Alert.alert('اسم اللاعب', 'الاسم يجب أن يكون بين حرفين و24 حرفاً.');
    if (!/^[a-z0-9_]{3,24}$/.test(handle)) return Alert.alert('اسم المستخدم', 'استخدم 3 إلى 24 حرفاً إنجليزياً أو رقماً أو _ فقط.');
    setBusy(true);
    const { data, error } = await supabase.from('profiles')
      .update({ display_name: name, username: handle, avatar_emoji: avatar, updated_at: new Date().toISOString() })
      .eq('id', user.id)
      .select('id,username,display_name,avatar_emoji,avatar_url')
      .single();
    setBusy(false);
    if (error) {
      Alert.alert('تعذر حفظ الملف', error.code === '23505' ? 'اسم المستخدم مستخدم من لاعب آخر.' : error.message);
      return;
    }
    onSaved(data);
    Alert.alert('تم الحفظ', 'تم تحديث ملف اللاعب على حسابك.');
  };

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
        <Text style={styles.logo}>SUPER GOAL</Text>
        <Text style={styles.title}>ملف اللاعب</Text>
        <Text style={styles.email}>{user.email}</Text>
        <Text selectable style={styles.email}>Player ID: {user.id}</Text>
        <Text style={styles.label}>صورتك الشخصية</Text>
        <View style={styles.avatars}>
          {AVATARS.map((item) => (
            <TouchableOpacity key={item} onPress={() => setAvatar(item)}
              style={[styles.avatar, avatar === item && styles.avatarSelected]}>
              <Text style={styles.avatarText}>{item}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <Text style={styles.label}>الاسم الظاهر داخل اللعبة</Text>
        <TextInput value={displayName} onChangeText={setDisplayName} maxLength={24}
          placeholder="اسم اللاعب" placeholderTextColor="#9aa8df" style={styles.input} />
        <Text style={styles.label}>اسم المستخدم الفريد</Text>
        <TextInput value={username} onChangeText={setUsername} maxLength={24}
          autoCapitalize="none" autoCorrect={false} placeholder="player_123" placeholderTextColor="#9aa8df"
          style={styles.input} />
        <TouchableOpacity style={[styles.primary,busy&&styles.disabled]} onPress={save} disabled={busy}>
          {busy ? <ActivityIndicator color="#281600" /> : <Text style={styles.primaryText}>حفظ التعديلات</Text>}
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onStore}><Text style={styles.secondaryText}>🛒 المتجر والمكافآت</Text></TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onFriends}><Text style={styles.secondaryText}>👥 البحث عن لاعبين وإضافة أصدقاء</Text></TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onHistory}><Text style={styles.secondaryText}>📜 سجل مبارياتي</Text></TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onLeaderboard}>
          <Text style={styles.secondaryText}>🏆 لوحة المتصدرين العالمية</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.secondary} onPress={onClose}>
          <Text style={styles.secondaryText}>العودة إلى المباراة</Text>
        </TouchableOpacity>
        <TouchableOpacity style={styles.signout} onPress={onSignOut}>
          <Text style={styles.signoutText}>تسجيل الخروج</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}

const styles=StyleSheet.create({
 root:{flex:1,backgroundColor:'#080d2b'},content:{padding:22,paddingTop:48,paddingBottom:40},
 logo:{fontSize:28,fontWeight:'900',fontStyle:'italic',color:'#ffd23a',textAlign:'center'},
 title:{fontSize:25,fontWeight:'900',color:'#fff',textAlign:'center',marginTop:14},
 email:{color:'#b8c5ff',textAlign:'center',marginVertical:8},
 label:{color:'#ffd23a',fontWeight:'800',textAlign:'right',marginTop:17,marginBottom:8},
 avatars:{flexDirection:'row',flexWrap:'wrap',justifyContent:'center',gap:9},
 avatar:{width:52,height:52,borderRadius:16,backgroundColor:'#1b286b',alignItems:'center',justifyContent:'center',borderWidth:2,borderColor:'transparent'},
 avatarSelected:{borderColor:'#ffd23a',backgroundColor:'#493c9a'},avatarText:{fontSize:27},
 input:{backgroundColor:'#101a49',borderWidth:1,borderColor:'#5264ae',borderRadius:12,padding:13,color:'#fff',fontSize:16,textAlign:'right'},
 primary:{backgroundColor:'#ffca35',padding:15,borderRadius:13,alignItems:'center',marginTop:22},
 primaryText:{color:'#321d00',fontSize:17,fontWeight:'900'},disabled:{opacity:.6},
 secondary:{backgroundColor:'#263777',padding:14,borderRadius:12,alignItems:'center',marginTop:12},
 secondaryText:{color:'#fff',fontWeight:'800'},signout:{padding:14,alignItems:'center',marginTop:12},
 signoutText:{color:'#ff7588',fontWeight:'900'},
});
