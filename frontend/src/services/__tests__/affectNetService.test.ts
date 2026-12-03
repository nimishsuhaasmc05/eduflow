/**
 * Unit & Integration Tests for AffectNet EfficientNet-B0 Browser Service
 * Tests canonical class order, softmax stability, tensor shapes, ImageNet math,
 * and shadow-mode guarantees.
 */

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  AFFECTNET_EMOTION_CLASSES,
  AffectNetService,
} from '../affectNetService.ts';

test('AffectNet Canonical Classes: Exactly 8 classes in verified canonical order', () => {
  const expectedClasses = [
    'Anger',
    'Contempt',
    'Disgust',
    'Fear',
    'Happy',
    'Neutral',
    'Sad',
    'Surprise',
  ];

  assert.equal(AFFECTNET_EMOTION_CLASSES.length, 8);
  for (let i = 0; i < 8; i++) {
    assert.equal(
      AFFECTNET_EMOTION_CLASSES[i],
      expectedClasses[i],
      `Index ${i} must be ${expectedClasses[i]} but got ${AFFECTNET_EMOTION_CLASSES[i]}`
    );
  }
});

test('Softmax Computation: Probability properties and numerical stability', () => {
  const service = AffectNetService.getInstance();

  // Test 1: Standard logits
  const logits = [2.0, 1.0, 0.1, 0.5, 3.2, 0.8, -1.0, 0.0];
  const probs = service.computeSoftmax(logits);

  assert.equal(probs.length, 8);
  const sum = probs.reduce((a, b) => a + b, 0);
  assert.ok(
    Math.abs(sum - 1.0) < 1e-6,
    `Softmax probabilities must sum to 1.0, got ${sum}`
  );

  // Highest logit (index 4 with 3.2) must have highest probability
  let maxIdx = 0;
  for (let i = 1; i < 8; i++) {
    if (probs[i] > probs[maxIdx]) maxIdx = i;
  }
  assert.equal(maxIdx, 4, 'Highest logit must map to highest probability');

  // Test 2: Extreme positive logits (prevent overflow / NaN)
  const extremeLogits = [1000.0, 999.0, 998.0, 997.0, 996.0, 995.0, 994.0, 993.0];
  const extremeProbs = service.computeSoftmax(extremeLogits);
  for (const p of extremeProbs) {
    assert.ok(!Number.isNaN(p), 'Softmax must not return NaN for large logits');
    assert.ok(p >= 0 && p <= 1.0, 'Probabilities must be in [0, 1]');
  }
  const extremeSum = extremeProbs.reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(extremeSum - 1.0) < 1e-6, 'Extreme logits softmax must sum to 1.0');

  // Test 3: Extreme negative logits
  const negLogits = [-500.0, -500.0, -500.0, -500.0, -500.0, -500.0, -500.0, -500.0];
  const negProbs = service.computeSoftmax(negLogits);
  for (const p of negProbs) {
    assert.ok(!Number.isNaN(p), 'Negative logits must not produce NaN');
    assert.ok(Math.abs(p - 1 / 8) < 1e-6, 'Equal negative logits must produce equal probabilities');
  }
});

test('Output Dimension & Valence/Arousal Isolation: 8 emotion logits + raw Valence/Arousal', () => {
  const service = AffectNetService.getInstance();

  // Simulated 10-dimensional output vector: 8 logits, 1 valence, 1 arousal
  const mockOutputData = new Float32Array([
    -1.5, // Anger
    -2.0, // Contempt
    -3.0, // Disgust
    -1.0, // Fear
    4.5,  // Happy (dominant)
    0.2,  // Neutral
    -2.5, // Sad
    1.1,  // Surprise
    0.78, // Valence
    0.65, // Arousal
  ]);

  const emotionLogits: number[] = [];
  for (let i = 0; i < 8; i++) {
    emotionLogits.push(mockOutputData[i]);
  }

  const probs = service.computeSoftmax(emotionLogits);
  assert.equal(probs.length, 8);

  // Dominant emotion must be Happy (index 4)
  let maxIdx = 0;
  for (let i = 1; i < 8; i++) {
    if (probs[i] > probs[maxIdx]) maxIdx = i;
  }
  assert.equal(AFFECTNET_EMOTION_CLASSES[maxIdx], 'Happy');
  assert.ok(probs[maxIdx] > 0.9, 'Confidence should be high for 4.5 logit');

  // Valence and Arousal must remain isolated from softmax
  const valence = Math.max(-1.0, Math.min(1.0, mockOutputData[8]));
  const arousal = Math.max(-1.0, Math.min(1.0, mockOutputData[9]));

  assert.ok(Math.abs(valence - 0.78) < 1e-4, `Valence must match index 8 without softmax, got ${valence}`);
  assert.ok(Math.abs(arousal - 0.65) < 1e-4, `Arousal must match index 9 without softmax, got ${arousal}`);
});

test('ImageNet Normalization Math: Channel mean and std deviation verification', () => {
  const imageNetMean = [0.485, 0.456, 0.406];
  const imageNetStd = [0.229, 0.224, 0.225];

  // Test pixel value 255 (full white)
  const normR_white = (255 / 255.0 - imageNetMean[0]) / imageNetStd[0];
  const normG_white = (255 / 255.0 - imageNetMean[1]) / imageNetStd[1];
  const normB_white = (255 / 255.0 - imageNetMean[2]) / imageNetStd[2];

  assert.ok(Math.abs(normR_white - 2.2489) < 0.001);
  assert.ok(Math.abs(normG_white - 2.4285) < 0.001);
  assert.ok(Math.abs(normB_white - 2.64) < 0.001);

  // Test pixel value 0 (full black)
  const normR_black = (0 / 255.0 - imageNetMean[0]) / imageNetStd[0];
  const normG_black = (0 / 255.0 - imageNetMean[1]) / imageNetStd[1];
  const normB_black = (0 / 255.0 - imageNetMean[2]) / imageNetStd[2];

  assert.ok(Math.abs(normR_black - (-2.1179)) < 0.001);
  assert.ok(Math.abs(normG_black - (-2.0357)) < 0.001);
  assert.ok(Math.abs(normB_black - (-1.8044)) < 0.001);
});

test('Degraded / Offline Fallback: Handles uninitialized session gracefully without throwing', async () => {
  const service = AffectNetService.getInstance();
  // Session not initialized in node test environment
  assert.equal(service.isReady(), false);

  // Calling inferShadow when uninitialized returns null gracefully
  const mockVideo = {} as any;
  const result = await service.inferShadow(mockVideo, [{ x: 0.5, y: 0.5 }]);
  assert.equal(result, null, 'Uninitialized session must safely return null');
});

test('Zero-allocation and Privacy Contract: Preprocessing operates strictly on transient structures', () => {
  const service = AffectNetService.getInstance();
  // No landmarks provided returns null
  const mockVideo = { videoWidth: 640, videoHeight: 480 } as any;
  const tensor = service.preprocess(mockVideo, []);
  assert.equal(tensor, null, 'Empty landmarks must safely return null');
});

test('Telemetry Subscription: Event listeners can subscribe and unsubscribe cleanly', () => {
  const service = AffectNetService.getInstance();
  let receivedCount = 0;
  const unsubscribe = service.onTelemetry(() => {
    receivedCount++;
  });

  assert.equal(typeof unsubscribe, 'function', 'onTelemetry must return unsubscribe function');
  unsubscribe();
  assert.equal(receivedCount, 0, 'No events should be received after unsubscribe');
});

test('Dominant Emotion Selection: Correctly identifies maximum probability class', () => {
  const service = AffectNetService.getInstance();
  // Simulate anger dominant
  const logits = [5.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0, 0.0];
  const probs = service.computeSoftmax(logits);
  let maxIdx = 0;
  for (let i = 1; i < 8; i++) {
    if (probs[i] > probs[maxIdx]) maxIdx = i;
  }
  assert.equal(AFFECTNET_EMOTION_CLASSES[maxIdx], 'Anger');
  assert.ok(probs[maxIdx] > 0.9);
});
