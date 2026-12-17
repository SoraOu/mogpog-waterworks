// Shared Material 3 tonal parts (PLAN-ui-edits-activity-log.md, part A, step 3).
// One tinted surface level for cards, no shadows; touch targets at least 48 px.
// Sunlight mode: everything black on white with 2 px borders (C.line).
import React from 'react';
import { Pressable, Text, TextInput, View, ViewStyle, StyleProp } from 'react-native';
import { Search, X, type LucideIcon } from 'lucide-react-native';
import { type Theme, Radius, Spacing, TOUCH, useTheme, makeStyles, fontFor } from '../constants/theme';

/** Card: tinted surface, rounded, no shadow (a 2 px border in sunlight mode). */
export function Card({ children, style }: { children: React.ReactNode; style?: StyleProp<ViewStyle> }) {
  const styles = useStyles();
  return <View style={[styles.card, style]}>{children}</View>;
}

type ButtonKind = 'filled' | 'tonal' | 'text';

const BUTTON_COLORS = (C: Theme): Record<ButtonKind, { bg: string; fg: string }> => ({
  filled: { bg: C.primary, fg: C.onPrimary },
  tonal: { bg: C.secondaryContainer, fg: C.onSecondaryContainer },
  text: { bg: 'transparent', fg: C.primary },
});

/** Button: filled (main action), tonal (second action) or text (quiet). */
export function Button({
  label,
  onPress,
  kind = 'filled',
  icon: Icon,
  height = TOUCH,
  disabled,
  busy,
  style,
}: {
  label: string;
  onPress: () => void;
  kind?: ButtonKind;
  icon?: LucideIcon;
  height?: number;
  disabled?: boolean;
  /** shows the label as it is but does nothing (a sync running) */
  busy?: boolean;
  style?: StyleProp<ViewStyle>;
}) {
  const C = useTheme();
  const styles = useStyles();
  const c = BUTTON_COLORS(C)[kind];
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || busy}
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy: !!busy }}
      style={({ pressed }) => [
        styles.button,
        {
          height,
          borderRadius: height / 2,
          backgroundColor: c.bg,
          opacity: disabled ? 0.5 : pressed ? 0.85 : 1,
        },
        C.sun && kind !== 'filled' ? { borderWidth: C.line, borderColor: C.onSurface } : null,
        style,
      ]}
    >
      {Icon ? <Icon size={20} color={c.fg} strokeWidth={2.25} /> : null}
      <Text style={[styles.buttonText, { color: c.fg }]}>{label}</Text>
    </Pressable>
  );
}

/** Round 48 px button with only an icon; `label` is read out by TalkBack. */
export function IconButton({
  icon: Icon,
  label,
  onPress,
  color,
  active,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  color?: string;
  /** filled (sunlight mode on) */
  active?: boolean;
}) {
  const C = useTheme();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={active !== undefined ? { selected: active } : undefined}
      style={({ pressed }) => ({
        width: TOUCH,
        height: TOUCH,
        borderRadius: TOUCH / 2,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: active ? C.onSurface : pressed ? C.surfaceContainerHigh : 'transparent',
        borderWidth: C.sun ? C.line : 0,
        borderColor: C.onSurface,
      })}
    >
      <Icon size={24} color={active ? C.background : color ?? C.onSurfaceVariant} />
    </Pressable>
  );
}

/** Chip: a choice (selected shows a check) or a status label (icon + color, never color alone). */
export function Chip({
  label,
  selected,
  onPress,
  icon: Icon,
  fg,
  bg,
}: {
  label: string;
  selected?: boolean;
  onPress?: () => void;
  icon?: LucideIcon;
  /** status chip colors; choice chips use the theme */
  fg?: string;
  bg?: string;
}) {
  const C = useTheme();
  const styles = useStyles();
  const color = fg ?? (selected ? C.onSecondaryContainer : C.onSurfaceVariant);
  const background = bg ?? (selected ? C.secondaryContainer : 'transparent');
  const content = (
    <>
      {Icon ? <Icon size={16} color={color} strokeWidth={2.5} /> : null}
      <Text style={[styles.chipText, { color }]} numberOfLines={1}>
        {label}
      </Text>
    </>
  );
  if (!onPress) {
    return (
      <View
        style={[
          styles.chip,
          styles.chipStatus,
          { backgroundColor: background },
          C.sun ? { borderWidth: C.line, borderColor: C.onSurface } : null,
        ]}
      >
        {content}
      </View>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      hitSlop={6}
      style={({ pressed }) => [
        styles.chip,
        styles.chipChoice,
        {
          backgroundColor: background,
          borderWidth: C.sun ? C.line : 1,
          borderColor: C.sun ? C.onSurface : selected ? C.secondaryContainer : C.outlineVariant,
          opacity: pressed ? 0.8 : 1,
        },
      ]}
    >
      {content}
    </Pressable>
  );
}

/** Number key for the reading pad: 60 px tall. */
export function NumKey({
  label,
  onPress,
  onLongPress,
  icon: Icon,
  accessibilityLabel,
}: {
  label?: string;
  onPress: () => void;
  onLongPress?: () => void;
  icon?: LucideIcon;
  accessibilityLabel?: string;
}) {
  const C = useTheme();
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      style={({ pressed }) => [styles.numKey, pressed ? { backgroundColor: C.sun ? '#DDDDDD' : C.outlineVariant } : null]}
    >
      {Icon ? (
        <Icon size={28} color={C.onSurface} />
      ) : (
        <Text style={[styles.numKeyText, (label?.length ?? 0) > 1 ? styles.numKeyWord : null]}>{label}</Text>
      )}
    </Pressable>
  );
}

/** Thin progress bar (4 px, or `height`). `value` is 0 to 1. */
export function ProgressBar({
  value,
  color,
  track,
  height = 4,
}: {
  value: number;
  color?: string;
  track?: string;
  height?: number;
}) {
  const C = useTheme();
  const pct = Math.max(0, Math.min(1, value)) * 100;
  return (
    <View
      accessibilityRole="progressbar"
      accessibilityValue={{ min: 0, max: 100, now: Math.round(pct) }}
      style={{
        height: C.sun ? height + 2 : height,
        borderRadius: height / 2,
        backgroundColor: track ?? C.surfaceContainerHigh,
        overflow: 'hidden',
        borderWidth: C.sun ? 1 : 0,
        borderColor: C.onSurface,
      }}
    >
      <View style={{ width: `${pct}%`, height: '100%', borderRadius: height / 2, backgroundColor: color ?? C.primary }} />
    </View>
  );
}

/** Round, tinted search field (56 px) with a clear button. */
export function SearchBar({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (t: string) => void;
  placeholder: string;
}) {
  const C = useTheme();
  const styles = useStyles();
  return (
    <View style={styles.search}>
      <Search size={24} color={C.onSurfaceVariant} />
      <TextInput
        style={styles.searchInput}
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={C.muted}
        accessibilityLabel={placeholder}
        returnKeyType="search"
        autoCorrect={false}
      />
      {value ? (
        <Pressable
          onPress={() => onChangeText('')}
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={8}
          style={styles.searchClear}
        >
          <X size={20} color={C.onSurfaceVariant} />
        </Pressable>
      ) : null}
    </View>
  );
}

/** A section heading with an optional note on the right ("6 assigned"). */
export function SectionHeader({ title, note }: { title: string; note?: string }) {
  const styles = useStyles();
  return (
    <View style={styles.section}>
      <Text style={styles.sectionTitle} accessibilityRole="header">
        {title}
      </Text>
      {note ? <Text style={styles.sectionNote}>{note}</Text> : null}
    </View>
  );
}

/** A 40 px round mark at the start of a list row: an icon on a tint. */
export function LeadIcon({ icon: Icon, fg, bg, label }: { icon: LucideIcon; fg: string; bg: string; label: string }) {
  const C = useTheme();
  return (
    <View
      accessible
      accessibilityLabel={label}
      style={{
        width: 40,
        height: 40,
        borderRadius: 20,
        alignItems: 'center',
        justifyContent: 'center',
        backgroundColor: bg,
        borderWidth: C.sun ? C.line : 0,
        borderColor: C.onSurface,
      }}
    >
      <Icon size={20} color={fg} />
    </View>
  );
}

const useStyles = makeStyles((C) => ({
  card: {
    backgroundColor: C.surfaceContainerLow,
    borderRadius: Radius.lg,
    padding: Spacing.md,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  button: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Spacing.sm,
    paddingHorizontal: Spacing.lg,
  },
  buttonText: { fontSize: 16, fontWeight: '500' },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: Radius.sm,
    paddingHorizontal: 12,
  },
  chipChoice: { minHeight: 40 },
  chipStatus: { minHeight: 28, paddingHorizontal: 10 },
  chipText: { fontSize: 14, fontWeight: '500' },
  numKey: {
    flexBasis: '31%',
    flexGrow: 1,
    height: 60,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.lg,
    backgroundColor: C.surfaceContainerHigh,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  numKeyText: { fontSize: 28, fontWeight: '500', color: C.onSurface, fontVariant: ['tabular-nums'] },
  numKeyWord: { fontSize: 16 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    height: 56,
    paddingLeft: Spacing.md,
    paddingRight: Spacing.sm,
    borderRadius: 28,
    backgroundColor: C.surfaceContainer,
    borderWidth: C.line,
    borderColor: C.onSurface,
  },
  searchInput: { flex: 1, fontSize: 16, color: C.onSurface, paddingVertical: 0 },
  searchClear: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  section: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    paddingTop: Spacing.sm,
    paddingHorizontal: 4,
  },
  sectionTitle: { fontSize: 16, fontWeight: '500', color: C.onSurface },
  sectionNote: { fontSize: 14, color: C.onSurfaceVariant },
}));

/** Keep `fontFor` reachable for inline styles that need the app font. */
export { fontFor };
