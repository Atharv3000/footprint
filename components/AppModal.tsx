import React from 'react';
import { Modal as NativeModal, ModalProps, Platform, StyleProp, StyleSheet, View, ViewStyle } from 'react-native';
import { SafeAreaFrameContext, SafeAreaInsetsContext, SafeAreaProvider, SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '@/constants/ThemeContext';

type Props = ModalProps & { children?: React.ReactNode; edgeToEdge?: boolean };

// Desktop web phone frame (app/_layout.tsx, components/AppSafeArea.tsx): a browser reports no safe areas,
// so inside the frame a modal is given the phone's insets directly. Kept inline (same numbers as
// PHONE_FRAME) so this file has no extra imports.
const FRAME_INSETS = { top: 50, bottom: 30, left: 0, right: 0 };
const FRAME_RECT = { x: 0, y: 0, width: 390, height: 844 };
function inPhoneFrame(): boolean {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return false;
  try {
    return window.self !== window.top;
  } catch {
    return true;
  }
}

function ModalSafeArea({ children }: { children?: React.ReactNode }) {
  if (inPhoneFrame()) {
    return (
      <SafeAreaFrameContext.Provider value={FRAME_RECT}>
        <SafeAreaInsetsContext.Provider value={FRAME_INSETS}>
          <View style={styles.fill}>{children}</View>
        </SafeAreaInsetsContext.Provider>
      </SafeAreaFrameContext.Provider>
    );
  }
  return <SafeAreaProvider style={styles.fill}>{children}</SafeAreaProvider>;
}

/** Each native modal is a separate presentation surface, with its own safe area.
 * Camera previews and custom bottom sheets opt out and protect their controls.
 */
export function AppModal({ children, edgeToEdge = false, ...props }: Props) {
  const { colors } = useTheme();
  const firstChild = React.Children.toArray(children).find(React.isValidElement);
  const childStyle = firstChild?.props as { style?: StyleProp<ViewStyle> } | undefined;
  const background = props.transparent ? 'transparent' : StyleSheet.flatten(childStyle?.style)?.backgroundColor || colors.background;
  return <NativeModal {...props}>
    <ModalSafeArea>
      {edgeToEdge ? children : <SafeAreaView style={[styles.fill, { backgroundColor: background }]} edges={['top', 'right', 'bottom', 'left']}>
        <View style={styles.fill}>{children}</View>
      </SafeAreaView>}
    </ModalSafeArea>
  </NativeModal>;
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
