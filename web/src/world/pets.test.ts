import { describe, expect, it } from 'vitest';
import { parsePetSkeleton, samplePetLine } from './pets';

const XML = `<dragonBones name="minipet" frameRate="24" version="2.3">
 <armature name="minipet">
  <bone name="body"><transform x="1" y="2" skX="0" skY="0" scX="1" scY="1"/></bone>
  <skin name=""><slot name="body" parent="body" z="3">
    <display name="image/body" type="image"><transform x="0.5" y="0" skX="0" skY="0" scX="1" scY="1" pX="7" pY="8"/></display>
  </slot></skin>
  <animation name="walk" duration="12" tweenEasing="NaN">
   <timeline name="body" scale="1" offset="0">
    <frame z="24" tweenEasing="0" duration="4"><transform x="0" y="0" skX="170" skY="170" scX="1" scY="1"/></frame>
    <frame z="25" duration="8"><transform x="10" y="-4" skX="-170" skY="-170" scX="1" scY="1"/></frame>
   </timeline>
  </animation>
 </armature>
 <armature name="minipet_b"/>
</dragonBones>`;

describe('pet skeleton', () => {
  const sk = parsePetSkeleton(XML);
  const line = sk.armatures.get('minipet')!.anims.get('walk')!.lines.get('body')!;

  it('reads slots, pivots and the back armature', () => {
    expect(sk.first).toBe('minipet');
    expect(sk.armatures.has('minipet_b')).toBe(true);
    expect(sk.armatures.get('minipet')!.slots[0].displays[0]).toMatchObject({ name: 'image/body', px: 7, py: 8 });
  });

  it('tweens by the shorter angle and holds frames without easing', () => {
    const mid = samplePetLine(line, 2)!;
    expect(mid.t[0]).toBeCloseTo(5);
    expect(mid.t[2]).toBeCloseTo(180);
    expect(samplePetLine(line, 11)!.t[0]).toBe(10);
    expect(samplePetLine([], 0)).toBeNull();
  });
});
