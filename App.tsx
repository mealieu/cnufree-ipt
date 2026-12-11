import React, { useEffect, useState } from 'react';
import { View, ActivityIndicator, Linking, Platform } from 'react-native';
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
import { AuthScreen, AuthScreenMode } from './src/screens/AuthScreen';
import { PublicProfileScreen } from './src/screens/PublicProfileScreen';
import { ResetPasswordScreen } from './src/screens/ResetPasswordScreen';
import { COLORS } from './src/constants/colors';
import { authService } from './src/services/authService';
import {
  clearRecoveryUrlFromBrowser,
  parsePasswordRecoveryUrl,
  PasswordRecoveryLinkParams,
} from './src/utils/passwordRecoveryUrl';

interface PublicWebRoute {
  mode: 'profile' | 'shared';
  identifier: string;
}

function safeDecodeURIComponent(value: string): string | null {
  try {
    return decodeURIComponent(value);
  } catch {
    return null;
  }
}

function parsePublicWebRoute(): PublicWebRoute | null {
  if (Platform.OS !== 'web' || typeof window === 'undefined') {
    return null;
  }
  const path = (window.location?.pathname || '').replace(/\/+$/, '');
  const profileMatch = path.match(/^\/profile\/([^/]+)$/i);
  if (profileMatch && profileMatch[1]) {
    const decoded = safeDecodeURIComponent(profileMatch[1]);
    if (!decoded) return null;
    return {
      mode: 'profile',
      identifier: decoded,
    };
  }
  const sharedMatch = path.match(/^\/shared\/([^/]+)$/i);
  if (sharedMatch && sharedMatch[1]) {
    const decoded = safeDecodeURIComponent(sharedMatch[1]);
    if (!decoded) return null;
    return {
      mode: 'shared',
      identifier: decoded,
    };
  }
  return null;
}

export default function App() {
  const [fontsLoaded, fontError] = useFonts({
    DMSans_400Regular,
    DMSans_400Regular_Italic,
    DMSans_500Medium,
    DMSans_700Bold,
  });

  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [showAuthScreen, setShowAuthScreen] = useState(false);
  const [authInitialMode, setAuthInitialMode] = useState<AuthScreenMode>('login');
  const [authInfoMessage, setAuthInfoMessage] = useState<string | null>(null);
  const [recoveryParams, setRecoveryParams] =
    useState<PasswordRecoveryLinkParams | null>(() => {
      if (Platform.OS === 'web' && typeof window !== 'undefined') {
        return parsePasswordRecoveryUrl(window.location.href);
      }
      return null;
    });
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

    const handlePossibleRecoveryUrl = (url: string | null | undefined) => {
      const parsed = parsePasswordRecoveryUrl(url);
      if (parsed && isMounted) {
        setRecoveryParams(parsed);
        clearRecoveryUrlFromBrowser();
      }
    };

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      if (parsePasswordRecoveryUrl(window.location.href)) {
        clearRecoveryUrlFromBrowser();
      }
      const onBrowserLocationChange = () => {
        handlePossibleRecoveryUrl(window.location.href);
      };
      window.addEventListener('hashchange', onBrowserLocationChange);
      window.addEventListener('popstate', onBrowserLocationChange);

      return () => {
        isMounted = false;
        window.removeEventListener('hashchange', onBrowserLocationChange);
        window.removeEventListener('popstate', onBrowserLocationChange);
      };
    }

    Linking.getInitialURL()
      .then((initialUrl) => {
        handlePossibleRecoveryUrl(initialUrl);
      })
      .catch(() => undefined);

    const urlSubscription = Linking.addEventListener('url', ({ url }) => {
      handlePossibleRecoveryUrl(url);
    });

    return () => {
      isMounted = false;
      urlSubscription.remove();
    };
  }, []);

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

  if ((!fontsLoaded && !fontError) || isCheckingSession) {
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

  if (recoveryParams) {
    return (
      <>
        <StatusBar style="dark" />
        <ResetPasswordScreen
          recoveryParams={recoveryParams}
          onResetSuccess={(message) => {
            setRecoveryParams(null);
            authService.setSessionActive(false);
            setIsAuthenticated(false);
            setAuthInitialMode('login');
            setAuthInfoMessage(message);
            setShowAuthScreen(true);
          }}
          onRequestNewLink={() => {
            setRecoveryParams(null);
            authService.setSessionActive(false);
            setIsAuthenticated(false);
            setAuthInitialMode('forgot');
            setAuthInfoMessage(null);
            setShowAuthScreen(true);
          }}
          onBackToSignIn={() => {
            setRecoveryParams(null);
            authService.setSessionActive(false);
            setIsAuthenticated(false);
            setAuthInitialMode('login');
            setAuthInfoMessage(null);
            setShowAuthScreen(true);
          }}
        />
      </>
    );
  }

  if (!isAuthenticated) {
    if (!showAuthScreen) {
      return (
        <>
          <StatusBar style="dark" />
          <WelcomeScreen
            onGetStarted={() => {
              setAuthInitialMode('login');
              setAuthInfoMessage(null);
              setShowAuthScreen(true);
            }}
          />
        </>
      );
    }

    return (
      <>
        <StatusBar style="dark" />
        <AuthScreen
          initialMode={authInitialMode}
          initialInfoMessage={authInfoMessage}
          onBack={() => {
            setAuthInitialMode('login');
            setAuthInfoMessage(null);
            setShowAuthScreen(false);
          }}
          onLoginSuccess={() => {
            setAuthInitialMode('login');
            setAuthInfoMessage(null);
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
