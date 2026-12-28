package bridge

import (
	"bytes"
	"encoding/binary"
	"image"
	"image/color"
	"image/draw"
	"image/png"
	"testing"
)

func TestHeadShotLaysTheAvatarOnTheBackground(t *testing.T) {
	fill := func(img draw.Image, r image.Rectangle, c color.Color) {
		draw.Draw(img, r, image.NewUniform(c), image.Point{}, draw.Src)
	}
	brown, blue := color.NRGBA{120, 80, 40, 255}, color.NRGBA{0, 100, 200, 255}
	whole := image.NewNRGBA(image.Rect(0, 0, wholeSide, wholeSide))
	fill(whole, whole.Bounds(), color.White)
	fill(whole, image.Rect(100, 60, 160, 140), brown)
	fill(whole, image.Rect(120, 90, 140, 110), color.White) // white inside the avatar stays white
	back := image.NewNRGBA(image.Rect(0, 0, headSide, headSide))
	fill(back, back.Bounds(), blue)
	cover := image.NewNRGBA(image.Rect(0, 0, 600, 500))
	fill(cover, cover.Bounds(), color.White)
	fill(cover, image.Rect(226, 176, 374, 324), color.Transparent)

	head := headShot(whole, back, cover)
	at := func(wx, wy int) color.NRGBA { return head.NRGBAAt(wx-headLeft, wy-headTop) }
	for name, c := range map[string][2]color.NRGBA{
		"avatar":     {at(110, 80), brown},
		"white eye":  {at(130, 100), {255, 255, 255, 255}},
		"background": {at(80, 80), blue},
		"rim":        {at(100, 80), {0, 80 * 100 / 255, 40 * 200 / 255, 255}},
		"corner":     {head.NRGBAAt(0, 0), {255, 255, 255, 255}},
	} {
		if c[0] != c[1] {
			t.Errorf("%s = %v, want %v", name, c[0], c[1])
		}
	}

	// The file keeps its alpha channel although the picture is opaque, and decodes to the same pixels.
	raw := clientPNG(head)
	if raw[24] != 8 || raw[25] != 6 {
		t.Fatalf("bit depth %d, colour type %d", raw[24], raw[25])
	}
	if n := binary.BigEndian.Uint32(raw[33:]); string(raw[37:41]) != "IDAT" || n > 8192 {
		t.Fatalf("first chunk after IHDR is %q with %d bytes", raw[37:41], n)
	}
	back2, err := png.Decode(bytes.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	if got := color.NRGBAModel.Convert(back2.At(130-headLeft, 60-headTop+5)); got != head.At(130-headLeft, 60-headTop+5) {
		t.Fatalf("decoded pixel %v", got)
	}
}
