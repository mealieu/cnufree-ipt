import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, Platform } from 'react-native';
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
import { PublicProfileScreen } from './src/screens/PublicProfileScreen';
import { COLORS } from './src/constants/colors';
import { authService } from './src/services/authService';

interface PublicWebRoute {
  mode: 'profile' | 'shared';
  identifier: string;
}

function parsePublicWebRoute(): PublicWebRoute | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return null;
  }
  const path = (window.location?.pathname || '').replace(/\/+$/, '');
  const profileMatch = path.match(/^\/profile\/([^/]+)$/i);
  if (profileMatch && profileMatch[1]) {
    return {
      mode: 'profile',
      identifier: decodeURIComponent(profileMatch[1]),
    };
  }
  const sharedMatch = path.match(/^\/shared\/([^/]+)$/i);
  if (sharedMatch && sharedMatch[1]) {
    return {
      mode: 'shared',
      identifier: decodeURIComponent(sharedMatch[1]),
    };
  }
  return null;
}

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
  const [publicRoute, setPublicRoute] = useState<PublicWebRoute | null>(() =>
    parsePublicWebRoute()
  );

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }
    const handlePopState = () => {
      setPublicRoute(parsePublicWebRoute());
    };
    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const handleLeavePublicRoute = () => {
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      try {
        window.history.pushState({}, '', '/');
      } catch {
        // Ignore history restrictions
      }
    }
    setPublicRoute(null);
  };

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

  if (publicRoute) {
    return (
      <>
        <StatusBar style="dark" />
        <PublicProfileScreen
          mode={publicRoute.mode}
          identifier={publicRoute.identifier}
          onGoHome={handleLeavePublicRoute}
        />
      </>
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
