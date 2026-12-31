import React, { useCallback, useRef, useState } from 'react';
import { BackHandler, ActivityIndicator, StatusBar, StyleSheet, Text, View } from 'react-native';
import { WebView } from 'react-native-webview';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GAME_HTML } from './gameHtml';

function Game() {
  const webView = useRef(null);
  const canGoBack = useRef(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);

  const onBackPress = useCallback(() => {
    if (canGoBack.current && webView.current) {
      webView.current.goBack();
      return true;
    }
    return false;
  }, []);

  React.useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', onBackPress);
    return () => sub.remove();
  }, [onBackPress]);

  return (
    <View style={styles.root}>
      <StatusBar hidden />
      <WebView
        ref={webView}
        source={{ html: GAME_HTML, baseUrl: 'https://supergoal.local' }}
        style={styles.webview}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        allowFileAccess
        allowUniversalAccessFromFileURLs={false}
        mixedContentMode="never"
        setSupportMultipleWindows={false}
        allowsInlineMediaPlayback
        mediaPlaybackRequiresUserAction={false}
        overScrollMode="never"
        bounces={false}
        scrollEnabled={false}
        onLoadStart={() => { setLoading(true); setFailed(false); }}
        onLoadEnd={() => setLoading(false)}
        onError={() => { setLoading(false); setFailed(true); }}
        onNavigationStateChange={(nav) => { canGoBack.current = nav.canGoBack; }}
        renderLoading={() => null}
        startInLoadingState
      />
      {loading && (
        <View style={styles.loading}>
          <ActivityIndicator size="large" color="#ffd23a" />
          <Text style={styles.loadingText}>جاري تجهيز SUPER GOAL...</Text>
        </View>
      )}
      {failed && (
        <View style={styles.error}>
          <Text style={styles.errorTitle}>تعذر تشغيل اللعبة</Text>
          <Text style={styles.errorText}>أغلق التطبيق وافتحه مرة أخرى، أو تحقق من سلامة ملفات اللعبة.</Text>
        </View>
      )}
    </View>
  );
}

export default function App() {
  return <SafeAreaProvider><Game /></SafeAreaProvider>;
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#0b1030' },
  webview: { flex: 1, backgroundColor: '#0b1030' },
  loading: { ...StyleSheet.absoluteFillObject, backgroundColor: '#0b1030', alignItems: 'center', justifyContent: 'center' },
  loadingText: { color: '#fff', marginTop: 14, fontSize: 16, fontWeight: '700' },
  error: { ...StyleSheet.absoluteFillObject, backgroundColor: '#0b1030', alignItems: 'center', justifyContent: 'center', padding: 28 },
  errorTitle: { color: '#ffd23a', fontSize: 22, fontWeight: '800', marginBottom: 10 },
  errorText: { color: '#fff', fontSize: 15, textAlign: 'center', lineHeight: 24 }
});
