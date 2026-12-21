import React, { useMemo } from 'react';
import Animated, { useAnimatedProps, useDerivedValue, type SharedValue } from 'react-native-reanimated';
import Svg, { Circle, G, Line, Path, Polygon, Rect, type LineProps, type PathProps, type RectProps } from 'react-native-svg';
import type { VectorExercise } from '@/constants/exerciseVector';
import { type JointCoordinate, resolveJointCoordinate } from '@/constants/exerciseMotion';
import { bodyShapes, buildRig, GROUND, sampleRig, type BodyShapes } from '@/constants/exerciseRig';

const ACircle = Animated.createAnimatedComponent(Circle), ALine = Animated.createAnimatedComponent(Line), APath = Animated.createAnimatedComponent(Path), ARect = Animated.createAnimatedComponent(Rect);
type Coordinate = number | JointCoordinate;
type Pose = SharedValue<number[][]>;
const c = (i: number, axis: number, offset = 0): JointCoordinate => ({ indices: [i], axis, offset });

const SKIN = '#D8E2DC', NEAR = '#B9C6BF', FAR = '#8E9C95', KIT = '#7F8D85';
/** The demo panel is a light green tint over a card; outlines need it as a solid colour. */
export const PANEL = { light: '#e9f2dd', dark: '#252d1b' };

function BodyPath({ shapes, part, ...rest }: Omit<PathProps, 'd'> & { shapes: SharedValue<BodyShapes>; part: keyof BodyShapes }) {
  const props = useAnimatedProps(() => ({ d: shapes.value[part] }));
  return <APath {...rest} animatedProps={props} />;
}
function MotionLine({ pose, x1 = 0, y1 = 0, x2 = 0, y2 = 0, ...rest }: Omit<LineProps, 'x1' | 'y1' | 'x2' | 'y2'> & { pose: Pose; x1?: Coordinate; y1?: Coordinate; x2?: Coordinate; y2?: Coordinate }) {
  const props = useAnimatedProps(() => ({ x1: resolveJointCoordinate(pose.value, x1), y1: resolveJointCoordinate(pose.value, y1), x2: resolveJointCoordinate(pose.value, x2), y2: resolveJointCoordinate(pose.value, y2) }));
  return <ALine {...rest} animatedProps={props} />;
}
function MotionRect({ pose, x = 0, y = 0, ...rest }: Omit<RectProps, 'x' | 'y'> & { pose: Pose; x?: Coordinate; y?: Coordinate }) {
  const props = useAnimatedProps(() => ({ x: resolveJointCoordinate(pose.value, x), y: resolveJointCoordinate(pose.value, y) }));
  return <ARect {...rest} animatedProps={props} />;
}

function MotionCircle({ pose, cx, cy, ...rest }: { pose: Pose; cx: Coordinate; cy: Coordinate; r: number; fill: string }) {
  const props = useAnimatedProps(() => ({ cx: resolveJointCoordinate(pose.value, cx), cy: resolveJointCoordinate(pose.value, cy) }));
  return <ACircle {...rest} animatedProps={props} />;
}

/**
 * An exercise drawn as a body with human proportions. Each frame, the pose is worked out on the UI
 * thread from the exercise's rig (bones turn about their joints, planted hands and feet stay put) and
 * turned into tapered limb shapes. With `progress` held still it doubles as the static thumbnail.
 */
export const NativeExerciseFigure = React.memo(function NativeExerciseFigure({ demo, progress, size, color, outline = '#EEF5EA' }: { demo: VectorExercise; progress: SharedValue<number>; size: number; color: string; outline?: string }) {
  const rig = useMemo(() => buildRig(demo), [demo]);
  const pose = useDerivedValue(() => sampleRig(rig, progress.value));
  const shapes = useDerivedValue(() => bodyShapes(rig, pose.value));
  const muscles = demo.muscles.join(' ');
  const armFocus = /biceps|triceps|forearms|shoulders/.test(muscles);
  const legFocus = /quadriceps|hamstrings|calves|glutes|adductors|abductors/.test(muscles);
  const trunkFocus = /chest|abdominals|back|lats|traps|lower back|middle back/.test(muscles);
  const [gripLeft, gripRight] = demo.barAt === 'shoulders' ? [3, 4] : [7, 8];
  const { s, tx, ty } = rig.fit;
  const H = rig.H;
  const floor = (GROUND - ty) / s;  // the ground line, in the body's own units
  // a thin rim in the panel's colour keeps near limbs readable where they cross the body
  const far = (focus: boolean) => (focus ? color : FAR);
  return <Svg width={size} height={size} viewBox={demo.focus === 'feet' ? '20 57 60 38' : '0 0 100 100'}>
    {demo.support !== 'pullup' && <Line x1={8} y1={GROUND + 0.7} x2={92} y2={GROUND + 0.7} stroke={color} strokeOpacity={.25} strokeWidth={1.2} strokeLinecap="round" />}
    <G transform={`translate(${tx} ${ty}) scale(${s})`}>
      {demo.support === 'bench' && <>
        <Line x1={17} y1={64} x2={68} y2={64} stroke={KIT} strokeWidth={3.5} strokeLinecap="round" />
        <Line x1={24} y1={64} x2={24} y2={88} stroke={KIT} strokeWidth={2} /><Line x1={61} y1={64} x2={61} y2={88} stroke={KIT} strokeWidth={2} />
      </>}
      {demo.support === 'proneBench' && <Line x1={30} y1={62} x2={79} y2={72} stroke={KIT} strokeWidth={4} strokeLinecap="round" />}
      {demo.support === 'seat' && <><Line x1={36} y1={64} x2={64} y2={64} stroke={KIT} strokeWidth={3} /><Line x1={50} y1={64} x2={50} y2={88} stroke={KIT} strokeWidth={2} /></>}
      {demo.support === 'pullup' && <Line x1={25} y1={7} x2={71} y2={7} stroke={KIT} strokeWidth={3} strokeLinecap="round" />}
      {demo.support === 'shoulderPads' && <Line x1={31} y1={34} x2={69} y2={34} stroke={KIT} strokeWidth={4} strokeLinecap="round" />}
      {demo.support === 'counter' && <>
        <MotionLine pose={pose} x1={c(7, 0, -5)} y1={c(7, 1, 4)} x2={c(7, 0, 16)} y2={c(7, 1, 4)} stroke={KIT} strokeWidth={3.5} strokeLinecap="round" />
        <MotionLine pose={pose} x1={c(7, 0, 10)} y1={c(7, 1, 4)} x2={c(7, 0, 10)} y2={floor} stroke={KIT} strokeWidth={2} />
      </>}
      {demo.support === 'footStep' && <>
        <MotionLine pose={pose} x1={c(13, 0, -9)} y1={c(13, 1, 4.5)} x2={c(13, 0, 9)} y2={c(13, 1, 4.5)} stroke={KIT} strokeWidth={3.5} strokeLinecap="round" />
        <MotionLine pose={pose} x1={c(13, 0, -5)} y1={c(13, 1, 4.5)} x2={c(13, 0, -5)} y2={floor} stroke={KIT} strokeWidth={2} />
        <MotionLine pose={pose} x1={c(13, 0, 5)} y1={c(13, 1, 4.5)} x2={c(13, 0, 5)} y2={floor} stroke={KIT} strokeWidth={2} />
      </>}
      {demo.support === 'footBall' && <Circle cx={48} cy={88} r={3} fill={color} opacity={.6} />}
      {demo.support === 'bike' && <>
        <Circle cx={24} cy={81} r={13} fill="none" stroke={KIT} strokeWidth={2} /><Circle cx={79} cy={81} r={13} fill="none" stroke={KIT} strokeWidth={2} />
        <Polygon points="24,81 43,59 55,80 24,81 66,59 79,81" fill="none" stroke={KIT} strokeWidth={2} strokeLinejoin="round" />
        <Line x1={53} y1={58} x2={66} y2={58} stroke={KIT} strokeWidth={3} strokeLinecap="round" />
      </>}
      {/* the far side first, a shade darker, so the near limbs read in front */}
      <BodyPath shapes={shapes} part="farLeg" fill={far(legFocus)} fillOpacity={legFocus ? .55 : 1} />
      <BodyPath shapes={shapes} part="farArm" fill={far(armFocus)} fillOpacity={armFocus ? .55 : 1} />
      <BodyPath shapes={shapes} part="neck" fill={SKIN} />
      <BodyPath shapes={shapes} part="torso" fill={trunkFocus ? color : NEAR} stroke={trunkFocus ? color : NEAR} strokeWidth={H * 0.05} strokeLinejoin="round" />
      <BodyPath shapes={shapes} part="head" fill={outline} stroke={outline} strokeWidth={H * 0.028} strokeLinejoin="round" />
      <BodyPath shapes={shapes} part="head" fill={SKIN} />
      <BodyPath shapes={shapes} part="nearLeg" fill={outline} stroke={outline} strokeWidth={H * 0.028} strokeLinejoin="round" />
      <BodyPath shapes={shapes} part="nearLeg" fill={legFocus ? color : NEAR} />
      <BodyPath shapes={shapes} part="nearArm" fill={outline} stroke={outline} strokeWidth={H * 0.028} strokeLinejoin="round" />
      <BodyPath shapes={shapes} part="nearArm" fill={armFocus ? color : NEAR} />
      {demo.equipment === 'barbell' && <>
        <MotionLine pose={pose} x1={c(gripLeft, 0, -7)} y1={c(gripLeft, 1)} x2={c(gripRight, 0, 7)} y2={c(gripRight, 1)} stroke={KIT} strokeWidth={2} strokeLinecap="round" />
        <MotionRect pose={pose} x={c(gripLeft, 0, -8)} y={c(gripLeft, 1, -5)} width={3} height={10} rx={1} fill="#4B5563" />
        <MotionRect pose={pose} x={c(gripRight, 0, 5)} y={c(gripRight, 1, -5)} width={3} height={10} rx={1} fill="#4B5563" />
      </>}
      {/dumbbell|kettlebell/.test(demo.equipment) && [8, 7].map(i => <React.Fragment key={`weight${i}`}>
        <MotionLine pose={pose} x1={c(i, 0, -4)} y1={c(i, 1)} x2={c(i, 0, 4)} y2={c(i, 1)} stroke={KIT} strokeWidth={2} />
        <MotionRect pose={pose} x={c(i, 0, -5.5)} y={c(i, 1, -3.5)} width={2.8} height={7} rx={1} fill="#4B5563" />
        <MotionRect pose={pose} x={c(i, 0, 2.7)} y={c(i, 1, -3.5)} width={2.8} height={7} rx={1} fill="#4B5563" />
      </React.Fragment>)}
      {demo.cableAt === 'top' && <>
        <MotionLine pose={pose} x1={c(7, 0)} y1={c(7, 1)} x2={7} y2={12} stroke={KIT} strokeWidth={1} strokeOpacity={.5} />
        <Circle cx={7} cy={12} r={2} fill={KIT} />
      </>}
      {demo.support === 'skates' && [13, 14, 15, 16].map(i => <MotionCircle pose={pose} key={`wheel${i}`} cx={c(i, 0)} cy={c(i, 1, 3)} r={1.5} fill={KIT} />)}
    </G>
  </Svg>;
});
