import React from 'react';
import { Composition } from 'remotion';
import { Intro, DURATION } from './Intro';

export const Root: React.FC = () => (
  <Composition id="Intro" component={Intro} durationInFrames={DURATION} fps={30} width={1600} height={1000} />
);
