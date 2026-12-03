import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator } from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  useFonts,
  DMSans_400Regular,
  DMSans_400Regular_Italic,
  DMSans_500Medium,
  DMSans_700Bold,
} from '@expo-google-fonts/dm-sans';
import { HomeScreen } from './src/screens/HomeScreen';
import { WelcomeScreen } from './src/screens/WelcomeScreen';
import { AuthScreen } from './src/screens/AuthScreen';
import { COLORS } from './src/constants/colors';
import { authService } from './src/services/authService';

export default function App() {
  const [fontsLoaded] = useFonts({
    DMSans_400Regular,
    DMSans_400Regular_Italic,
    DMSans_500Medium,
    DMSans_700Bold,
  });

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState(false);
  const [isCheckingSession, setIsCheckingSession] = useState(true);

  useEffect(() => {
    let isMounted = true;

    authService
      .restoreSession()
      .then((restored) => {
        if (isMounted) {
          setIsAuthenticated(restored);
        }
      })
      .finally(() => {
        if (isMounted) {
          setIsCheckingSession(false);
        }
      });

    return () => {
      isMounted = false;
    };
  }, []);

  if (!fontsLoaded || isCheckingSession) {
    return (
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: COLORS.cream,
        }}
      >
        <StatusBar style="dark" />
        <ActivityIndicator size="large" color={COLORS.darkGreen} />
      </View>
    );
  }

  if (!isAuthenticated) {
    if (!showAuthScreen) {
      return (
        <>
          <StatusBar style="dark" />
          <WelcomeScreen onGetStarted={() => setShowAuthScreen(true)} />
        </>
      );
    }

    return (
      <>
        <StatusBar style="dark" />
        <AuthScreen
          onBack={() => setShowAuthScreen(false)}
          onLoginSuccess={() => {
            setIsAuthenticated(true);
            setShowAuthScreen(false);
          }}
        />
      </>
    );
  }

  return (
    <>
      <StatusBar style="dark" />
      <HomeScreen
        onLogout={() => {
          setIsAuthenticated(false);
          setShowAuthScreen(false);
        }}
      />
    </>
  );
}
