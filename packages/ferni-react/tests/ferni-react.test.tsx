import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import {
  Avatar,
  Badge,
  Button,
  Card,
  CardBody,
  CardHeader,
  DURATION,
  EASING,
  FerniProvider,
  Icon,
  MICRO_EXPRESSIONS,
  VoiceIndicator,
  emotionStates,
  getExpressionState,
  iconNames,
  interpolateExpressions,
  personas,
  playMicroExpression,
} from '../src/index';

describe('@ferni/react exports and rendering', () => {
  it('renders core components with FerniProvider to valid markup', () => {
    const html = renderToStaticMarkup(
      <FerniProvider defaultPersona="ferni">
        <Avatar persona="ferni" size={160} expression="happy" />
        <Button variant="primary">Begin a real conversation</Button>
        <Badge variant="success">Connected</Badge>
        <Card>
          <CardHeader>Your Space</CardHeader>
          <CardBody>Warm, grounded support</CardBody>
        </Card>
        <Icon name="heart" size="md" />
        <VoiceIndicator state="listening" persona="ferni" />
      </FerniProvider>
    );

    expect(html).toContain('ferni-avatar');
    expect(html).toContain('ferni-button--primary');
    expect(html).toContain('Begin a real conversation');
    expect(html).toContain('Connected');
    expect(html).toContain('Your Space');
    expect(html).toContain('<svg');
  });

  it('exposes persona tokens, animation constants, icons, and emotion states', () => {
    expect(personas.ferni.colors.primary).toBeTruthy();
    expect(DURATION.fast).toBeGreaterThan(0);
    expect(DURATION.slow).toBeGreaterThan(DURATION.fast);
    expect(EASING.spring).toContain('cubic-bezier');
    expect(iconNames.length).toBeGreaterThan(0);
    expect(emotionStates).toContain('calm');
  });

  it('interpolates avatar expressions and plays subliminal micro-expressions', () => {
    const neutral = getExpressionState('neutral');
    const happy = getExpressionState('happy');
    const mid = interpolateExpressions('neutral', 'happy', 0.5);

    expect(mid.eyeWhite.scaleX).toBeCloseTo((neutral.eyeWhite.scaleX + happy.eyeWhite.scaleX) / 2);
    expect(mid.smileCrease.opacity).toBeCloseTo(
      (neutral.smileCrease.opacity + happy.smileCrease.opacity) / 2
    );

    vi.useFakeTimers();
    const applied: string[] = [];
    playMicroExpression('recognition', (expr) => applied.push(expr), 'listening');
    expect(applied).toEqual([MICRO_EXPRESSIONS.recognition.expression]);
    vi.advanceTimersByTime(MICRO_EXPRESSIONS.recognition.duration);
    expect(applied).toEqual([MICRO_EXPRESSIONS.recognition.expression, 'listening']);
    vi.useRealTimers();
  });
});
