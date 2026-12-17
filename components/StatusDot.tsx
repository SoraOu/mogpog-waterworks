import React from 'react';
import { View, StyleSheet } from 'react-native';
import { StatusColor } from '../types';
import { type Theme, useTheme, makeStyles } from '../constants/theme';

const colorMap = (C: Theme): Record<StatusColor, string> => ({
  green: C.green,
  orange: C.orange,
  red: C.red,
  gray: C.gray,
});

interface Props {
  status: StatusColor;
  size?: number;
}

export default function StatusDot({ status, size = 10 }: Props) {
  const C = useTheme();
  const styles = useStyles();
  return (
    <View
      style={[
        styles.dot,
        { width: size, height: size, borderRadius: size / 2, backgroundColor: colorMap(C)[status] },
      ]}
    />
  );
}

const useStyles = makeStyles((C) => ({
  dot: { flexShrink: 0 },
}));
