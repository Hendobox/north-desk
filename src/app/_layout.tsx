import "react-native-gesture-handler";
import "../global.css";

import {
  Inter_400Regular,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
} from "@expo-google-fonts/inter";
import { Nunito_800ExtraBold, Nunito_900Black } from "@expo-google-fonts/nunito";
import { useFonts } from "expo-font";
import { QueryClientProvider } from "@tanstack/react-query";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { StatusBar } from "expo-status-bar";
import { useColorScheme as useNativewindScheme } from "nativewind";
import { useEffect } from "react";
import { Text, TextInput, useColorScheme } from "react-native";
import { GestureHandlerRootView } from "react-native-gesture-handler";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AppFrame } from "@/components/app-frame";
import { assertShippingMode } from "@/config/features";
import { FONT_CAP } from "@/lib/responsive";

assertShippingMode();
import { queryClient } from "@/lib/query-client";
import { AuthProvider } from "@/providers/auth-provider";

const textDefaults = { allowFontScaling: true, maxFontSizeMultiplier: FONT_CAP };
Object.assign(Text, { defaultProps: { ...Text.defaultProps, ...textDefaults } });
Object.assign(TextInput, { defaultProps: { ...TextInput.defaultProps, ...textDefaults } });

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const systemScheme = useColorScheme();
  const { setColorScheme } = useNativewindScheme();
  const [loaded, error] = useFonts({
    Nunito_800ExtraBold,
    Nunito_900Black,
    Inter_400Regular,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
  });

  useEffect(() => {
    setColorScheme(systemScheme === "dark" ? "dark" : "light");
  }, [setColorScheme, systemScheme]);

  useEffect(() => {
    if (loaded || error) {
      SplashScreen.hideAsync();
    }
  }, [error, loaded]);

  if (!loaded && !error) {
    return null;
  }

  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <SafeAreaProvider>
        <QueryClientProvider client={queryClient}>
          <AuthProvider>
            <StatusBar style="light" />
            <AppFrame>
              <Stack
                screenOptions={{
                  headerShown: false,
                  contentStyle: { backgroundColor: "#171033" },
                }}
              />
            </AppFrame>
          </AuthProvider>
        </QueryClientProvider>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}
