import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View, Animated, Dimensions } from 'react-native';
import LottieView from 'lottie-react-native';
import { useTheme } from '../context/ThemeContext';

const { width, height } = Dimensions.get('window');

export default function SplashOverlay({ visible }) {
  const { colors } = useTheme();
  const fadeAnim = useRef(new Animated.Value(1)).current;
  const [shouldRender, setShouldRender] = useState(true);

  useEffect(() => {
    if (!visible) {
      Animated.timing(fadeAnim, {
        toValue: 0,
        duration: 800,
        useNativeDriver: true,
      }).start(() => {
        setShouldRender(false);
      });
    } else {
      setShouldRender(true);
      fadeAnim.setValue(1);
    }
  }, [visible]);

  if (!shouldRender) return null;

  return (
    <Animated.View style={[styles.overlay, { backgroundColor: colors.background, opacity: fadeAnim }]}>
      <View style={styles.animationContainer}>
        <LottieView
          source={require('../../assets/animations/flask_loading.json')}
          style={styles.animation}
          autoPlay
          loop
        />
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  overlay: {
    ...StyleSheet.absoluteFillObject,
    zIndex: 99999,
    justifyContent: 'center',
    alignItems: 'center',
    width: width,
    height: height,
  },
  animationContainer: {
    width: 200,
    height: 200,
    justifyContent: 'center',
    alignItems: 'center',
  },
  animation: {
    width: '100%',
    height: '100%',
  },
});
