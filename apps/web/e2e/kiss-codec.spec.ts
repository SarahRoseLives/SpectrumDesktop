import { expect, test } from '@playwright/test';
import {
	KissDecoder,
	decodeAx25Info,
	encodeAx25UiFrame,
	encodeKissFrame,
	formatAddress,
	formatAx25Path,
	parseAx25,
	type KissFrame
} from '../src/lib/tnc/kiss';

test('AX.25 UI and KISS codecs round-trip', () => {
	const ax25 = encodeAx25UiFrame({
		source: 'N0CALL-1',
		destination: 'APRS',
		path: ['WIDE1-1', 'WIDE2-2'],
		info: 'hello'
	});
	const parsed = parseAx25(ax25);
	expect(parsed).not.toBeNull();
	expect(formatAddress(parsed!.source)).toBe('N0CALL-1');
	expect(formatAddress(parsed!.destination)).toBe('APRS');
	expect(formatAx25Path(parsed!)).toBe('WIDE1-1,WIDE2-2');
	expect(decodeAx25Info(parsed!)).toBe('hello');
	expect(parsed!.control).toBe(0x03);
	expect(parsed!.pid).toBe(0xf0);
});

test('KISS escaping and decoder handle multiple frames', () => {
	const data = Uint8Array.from([0xc0, 0xdb, 0x7e, 0xdc, 0xdd]);
	const encoded = encodeKissFrame(0x10, data);
	const frames: KissFrame[] = [];
	const decoder = new KissDecoder((frame) => frames.push(frame));
	decoder.push(encoded);
	decoder.push(encodeKissFrame(0x00, new TextEncoder().encode('next')));
	expect(frames).toHaveLength(2);
	expect(frames[0].port).toBe(1);
	expect(frames[0].command).toBe(0);
	expect([...frames[0].data]).toEqual([...data]);
	expect(frames[1].port).toBe(0);
	expect(new TextDecoder().decode(frames[1].data)).toBe('next');
});
