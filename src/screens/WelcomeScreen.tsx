import React, { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  SafeAreaView,
  Platform,
  StatusBar as RNStatusBar,
  ScrollView,
  Animated,
  TouchableOpacity,
  useWindowDimensions,
} from 'react-native';
import { COLORS } from '../constants/colors';
import { FONTS } from '../constants/typography';
import { FeatureCard } from '../components/FeatureCard';
import { PrimaryButton } from '../components/PrimaryButton';
import Scanner from '../components/Scanner';

export interface WelcomeScreenProps {
  onGetStarted?: () => void;
}

interface FeatureCardItem {
  id: string;
  title: string;
  description: string;
  icon: string;
}

const FEATURE_CARDS: readonly FeatureCardItem[] = [
  {
    id: 'organize',
    title: 'Organize your schedule',
    description: 'See your week in one clear view.',
    icon: '🗂️',
  },
  {
    id: 'connect',
    title: 'Connect with friends',
    description: 'Share availability with the people you choose.',
    icon: '🧑‍🤝‍🧑',
  },
  {
    id: 'find',
    title: 'Find common free time',
    description: "Make plans when everyone's available.",
    icon: '📋',
  },
];

const INITIAL_ACTIVE_INDEX = 1;

type CardSlot = 'center' | 'right' | 'left';

interface SlotConfig {
  slot: CardSlot;
  translateX: number;
  translateY: number;
  rotate: number;
  scale: number;
}

function getSlotConfig(cardIndex: number, activeIndex: number): SlotConfig {
  const total = FEATURE_CARDS.length;
  const offset = (cardIndex - activeIndex + total) % total;

  if (offset === 0) {
    return { slot: 'center', translateX: 0, translateY: 0, rotate: 0, scale: 1 };
  }

  if (offset === 1) {
    return { slot: 'right', translateX: 90, translateY: 15, rotate: 12, scale: 0.94 };
  }

  return { slot: 'left', translateX: -90, translateY: 15, rotate: -12, scale: 0.94 };
}

export const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onGetStarted }) => {
  const { width: viewportWidth } = useWindowDimensions();
  const stackScale = Math.min(1, Math.max(0.76, (viewportWidth - 36) / 352));
  const [activeIndex, setActiveIndex] = useState(INITIAL_ACTIVE_INDEX);
  const prevIndexRef = useRef(INITIAL_ACTIVE_INDEX);

  const animValues = useRef(
    FEATURE_CARDS.map((_, idx) => {
      const initial = getSlotConfig(idx, INITIAL_ACTIVE_INDEX);
      return {
        translateX: new Animated.Value(initial.translateX),
        translateY: new Animated.Value(initial.translateY),
        rotate: new Animated.Value(initial.rotate),
        scale: new Animated.Value(initial.scale),
      };
    })
  ).current;

  useEffect(() => {
    const springConfig = {
      tension: 65,
      friction: 10,
      useNativeDriver: Platform.OS !== 'web',
    };

    const animations = FEATURE_CARDS.flatMap((_, idx) => {
      const target = getSlotConfig(idx, activeIndex);
      const anim = animValues[idx];

      return [
        Animated.spring(anim.translateX, {
          toValue: target.translateX,
          ...springConfig,
        }),
        Animated.spring(anim.translateY, {
          toValue: target.translateY,
          ...springConfig,
        }),
        Animated.spring(anim.rotate, {
          toValue: target.rotate,
          ...springConfig,
        }),
        Animated.spring(anim.scale, {
          toValue: target.scale,
          ...springConfig,
        }),
      ];
    });

    const composite = Animated.parallel(animations);
    composite.start();
    prevIndexRef.current = activeIndex;

    return () => {
      composite.stop();
    };
  }, [activeIndex, animValues]);

  const handleCardPress = (cardIndex: number) => {
    setActiveIndex((current) =>
      cardIndex === current ? (current + 1) % FEATURE_CARDS.length : cardIndex
    );
  };

  const prevIndex = prevIndexRef.current;

  return (
    <SafeAreaView style={styles.container}>
      <View style={styles.backgroundEffect} pointerEvents="none">
        <Scanner
          color1="#c0e6ba"
          color2="#10b981"
          color3="#FFFFFF"
          speed={0.5}
          sweepSpeed={0.25}
          sweepWidth={1.6}
          trail={0.5}
          ripple={0.22}
          bandDensity={11}
          glow={0.6}
          scanDirection="vertical"
          colorSpread={0.7}
          scanline
          scanlineIntensity={0.5}
          mouseInteraction
          clickEffect="ping"
        />
      </View>
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={styles.scrollContent}
        bounces={false}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.content}>
          {/* Welcome Heading */}
          <Text style={styles.welcomeHeading}>WELCOME TO CNUFREE</Text>

          {/* Interactive Overlapping Cards Stack */}
          <View style={styles.stackSection}>
            <View
              style={[
                styles.cardsContainer,
                stackScale < 1 ? { transform: [{ scale: stackScale }] } : null,
              ]}
            >
              {FEATURE_CARDS.map((card, idx) => {
                const { slot } = getSlotConfig(idx, activeIndex);
                const isCenter = slot === 'center';
                const anim = animValues[idx];

                const zIndex = isCenter
                  ? 10
                  : idx === prevIndex && prevIndex !== activeIndex
                    ? 5
                    : slot === 'left'
                      ? 2
                      : 1;

                const rotate = anim.rotate.interpolate({
                  inputRange: [-12, 0, 12],
                  outputRange: ['-12deg', '0deg', '12deg'],
                });

                return (
                  <Animated.View
                    key={card.id}
                    style={[
                      styles.cardWrapper,
                      {
                        zIndex,
                        elevation: isCenter ? 6 : zIndex,
                        transform: [
                          { translateX: anim.translateX },
                          { translateY: anim.translateY },
                          { rotate },
                          { scale: anim.scale },
                        ],
                      },
                    ]}
                  >
                    <FeatureCard
                      title={card.title}
                      description={card.description}
                      icon={card.icon}
                      isCenter={isCenter}
                      alignRight={slot === 'right'}
                      onPress={() => handleCardPress(idx)}
                      accessibilityLabel={
                        isCenter
                          ? `${card.title}. Tap to switch to next feature card`
                          : `Show ${card.title}`
                      }
                    />
                  </Animated.View>
                );
              })}
            </View>

            {/* Card Stack Indicators */}
            <View style={styles.dotsRow}>
              {FEATURE_CARDS.map((card, idx) => {
                const isActive = idx === activeIndex;
                return (
                  <TouchableOpacity
                    key={card.id}
                    onPress={() => setActiveIndex(idx)}
                    style={[styles.dot, isActive && styles.dotActive]}
                    hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${card.title}`}
                    accessibilityState={{ selected: isActive }}
                  />
                );
              })}
            </View>
          </View>

          {/* Text and Call to Action Section */}
          <View style={styles.textSection}>
            <Text style={styles.mainHeadline}>Turn free time into plans</Text>
            <Text style={styles.supportingDescription}>
              Spend less time coordinating and more time enjoying the moments that matter.
            </Text>
          </View>

          <PrimaryButton
            label="Get Started"
            onPress={() => onGetStarted?.()}
            style={styles.buttonSpacing}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.cream,
    position: 'relative',
    paddingTop: Platform.OS === 'android' ? (RNStatusBar.currentHeight || 0) : 0,
  },
  backgroundEffect: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 0,
  },
  scrollView: {
    flex: 1,
    zIndex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  content: {
    flex: 1,
    paddingHorizontal: 30,
    justifyContent: 'space-evenly',
    maxWidth: 420,
    alignSelf: 'center',
    width: '100%',
    minHeight: 560,
  },
  welcomeHeading: {
    fontFamily: FONTS.bold,
    fontSize: 24,
    color: COLORS.textDark,
    textAlign: 'center',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginTop: 20,
  },
  stackSection: {
    alignItems: 'center',
    marginVertical: 16,
    overflow: 'hidden',
    width: '100%',
  },
  cardsContainer: {
    height: 268,
    width: '100%',
    justifyContent: 'center',
    alignItems: 'center',
    position: 'relative',
  },
  cardWrapper: {
    position: 'absolute',
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 10,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: COLORS.lightMutedGreen,
    opacity: 0.55,
  },
  dotActive: {
    width: 22,
    backgroundColor: COLORS.darkGreen,
    opacity: 1,
  },
  textSection: {
    alignItems: 'center',
    marginBottom: 20,
  },
  mainHeadline: {
    fontFamily: FONTS.bold,
    fontSize: 24,
    color: COLORS.textDark,
    marginBottom: 12,
    textAlign: 'center',
  },
  supportingDescription: {
    fontFamily: FONTS.italic,
    fontSize: 13,
    color: COLORS.textDark,
    lineHeight: 20,
    textAlign: 'left',
    alignSelf: 'center',
    width: '90%',
  },
  buttonSpacing: {
    marginBottom: 40,
    alignSelf: 'center',
  },
});
