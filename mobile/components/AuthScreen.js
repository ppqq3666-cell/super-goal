import React, { useState } from 'react';
import {
  ActivityIndicator, KeyboardAvoidingView, Platform, StyleSheet,
  Text, TextInput, TouchableOpacity, View,
} from 'react-native';
import { supabase } from '../lib/supabase';

export default function AuthScreen() {
  const [mode, setMode] = useState('signin');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const submit = async () => {
    const cleanEmail = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(cleanEmail)) return setMessage('اكتب بريداً إلكترونياً صحيحاً.');
    if (password.length < 8) return setMessage('كلمة المرور يجب أن تكون 8 أحرف على الأقل.');
    if (mode === 'signup' && displayName.trim().length < 2) return setMessage('اكتب اسم لاعب من حرفين على الأقل.');
    setBusy(true);
    setMessage('');
    try {
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: { data: { display_name: displayName.trim().slice(0, 24) } },
        });
        if (error) throw error;
        if (!data.session) {
          setMessage('تم إنشاء الحساب. افتح رسالة التأكيد في بريدك الإلكتروني، ثم ارجع وسجّل الدخول.');
        } else {
          setMessage('تم إنشاء حسابك بنجاح.');
        }
      } else {
        const { error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });
        if (error) throw error;
      }
    } catch (error) {
      const raw = String(error?.message || '');
      const friendly = raw.includes('Invalid login credentials') ? 'البريد أو كلمة المرور غير صحيحة.'
        : raw.includes('User already registered') ? 'هذا البريد مسجل مسبقاً. جرّب تسجيل الدخول.'
        : raw.includes('Email not confirmed') ? 'أكد بريدك الإلكتروني أولاً من الرسالة المرسلة إليك.'
        : raw || 'تعذر إكمال العملية. حاول مرة أخرى.';
      setMessage(friendly);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView style={styles.root} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <View style={styles.card}>
        <Text style={styles.ball}>⚽</Text>
        <Text style={styles.logo}>SUPER GOAL</Text>
        <Text style={styles.heading}>{mode === 'signup' ? 'أنشئ حساب لاعب' : 'مرحباً بعودتك'}</Text>
        <Text style={styles.sub}>حسابك يحفظ ملفك ونتائجك على جميع أجهزتك</Text>
        {mode === 'signup' && (
          <TextInput value={displayName} onChangeText={setDisplayName} placeholder="اسم اللاعب"
            placeholderTextColor="#9aa8df" style={styles.input} maxLength={24} />
        )}
        <TextInput value={email} onChangeText={setEmail} placeholder="البريد الإلكتروني"
          placeholderTextColor="#9aa8df" style={styles.input} keyboardType="email-address"
          autoCapitalize="none" autoCorrect={false} textContentType="emailAddress" />
        <TextInput value={password} onChangeText={setPassword} placeholder="كلمة المرور (8 أحرف على الأقل)"
          placeholderTextColor="#9aa8df" style={styles.input} secureTextEntry
          autoCapitalize="none" textContentType={mode === 'signup' ? 'newPassword' : 'password'} />
        {!!message && <Text style={styles.message}>{message}</Text>}
        <TouchableOpacity style={[styles.primary, busy && styles.disabled]} onPress={submit} disabled={busy}>
          {busy ? <ActivityIndicator color="#281600" /> :
            <Text style={styles.primaryText}>{mode === 'signup' ? 'إنشاء الحساب' : 'تسجيل الدخول'}</Text>}
        </TouchableOpacity>
        <TouchableOpacity onPress={() => { setMode(mode === 'signup' ? 'signin' : 'signup'); setMessage(''); }}>
          <Text style={styles.switch}>{mode === 'signup' ? 'لديك حساب؟ سجّل الدخول' : 'ليس لديك حساب؟ أنشئ حساباً جديداً'}</Text>
        </TouchableOpacity>
        <Text style={styles.foot}>اتصال آمن · تشفير جلسة الدخول على الجهاز</Text>
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  root:{flex:1,backgroundColor:'#080d2b',justifyContent:'center',padding:20},
  card:{backgroundColor:'#121d55',borderColor:'#6954d9',borderWidth:1,borderRadius:24,padding:22},
  ball:{fontSize:48,textAlign:'center'},logo:{fontSize:34,fontWeight:'900',fontStyle:'italic',color:'#ffd23a',textAlign:'center'},
  heading:{fontSize:23,fontWeight:'900',color:'#fff',textAlign:'center',marginTop:20},
  sub:{fontSize:13,color:'#c1ccff',textAlign:'center',marginTop:7,marginBottom:18},
  input:{backgroundColor:'#091238',borderWidth:1,borderColor:'#5364ac',borderRadius:13,padding:14,color:'#fff',fontSize:16,textAlign:'right',marginBottom:12},
  primary:{backgroundColor:'#ffca35',borderRadius:13,padding:15,alignItems:'center',marginTop:4},
  primaryText:{color:'#321d00',fontSize:17,fontWeight:'900'},disabled:{opacity:.6},
  switch:{color:'#d8dfff',textAlign:'center',fontWeight:'800',padding:16},
  message:{color:'#ffd978',textAlign:'center',lineHeight:22,marginBottom:10},
  foot:{color:'#8392d1',textAlign:'center',fontSize:11,marginTop:10},
});
