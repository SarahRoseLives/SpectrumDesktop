import { expect, test } from '@playwright/test';
import {
	KissDecoder,
	addressControlType,
	decodeAx25Info,
	encodeAx25Frame,
	encodeAx25UiFrame,
	encodeIFrameControl,
	encodeKissFrame,
	encodeSFrameControl,
	encodeUFrameControl,
	formatAddress,
	formatAx25Path,
	parseAx25,
	type KissFrame
} from '../src/lib/tnc/kiss';

test('AX.25 UI and KISS codecs round-trip', () => {
	const ax25 = encodeAx25UiFrame({
		source: 'N0CALL-1',
		destination: 'N0CALL-2',
		path: ['DIGI-1', 'DIGI-2'],
		info: 'hello'
	});
	const parsed = parseAx25(ax25);
	expect(parsed).not.toBeNull();
	expect(formatAddress(parsed!.source)).toBe('N0CALL-1');
	expect(formatAddress(parsed!.destination)).toBe('N0CALL-2');
	expect(formatAx25Path(parsed!)).toBe('DIGI-1,DIGI-2');
	expect(decodeAx25Info(parsed!)).toBe('hello');
	expect(parsed!.control).toBe(0x03);
	expect(parsed!.pid).toBe(0xf0);
	expect(addressControlType(parsed!.control)).toBe('UI');
});

test('AX.25 connected-mode control frames round-trip', () => {
	const sabm = encodeAx25Frame({
		source: 'N0CALL-1',
		destination: 'N0CALL-2',
		control: encodeUFrameControl('SABM', true)
	});
	const parsedSabm = parseAx25(sabm);
	expect(parsedSabm).not.toBeNull();
	expect(addressControlType(parsedSabm!.control)).toBe('SABM');
	expect(parsedSabm!.pid).toBeUndefined();
	expect(parsedSabm!.info).toHaveLength(0);

	const info = new TextEncoder().encode('session text');
	const iFrame = encodeAx25Frame({
		source: 'N0CALL-1',
		destination: 'N0CALL-2',
		control: encodeIFrameControl(3, 5),
		info
	});
	const parsedI = parseAx25(iFrame);
	expect(parsedI).not.toBeNull();
	expect(addressControlType(parsedI!.control)).toBe('I');
	expect((parsedI!.control >> 1) & 7).toBe(3);
	expect((parsedI!.control >> 5) & 7).toBe(5);
	expect(parsedI!.pid).toBe(0xf0);
	expect(decodeAx25Info(parsedI!)).toBe('session text');

	const rr = encodeAx25Frame({
		source: 'N0CALL-2',
		destination: 'N0CALL-1',
		control: encodeSFrameControl('RR', 2, true)
	});
	const parsedRr = parseAx25(rr);
	expect(parsedRr).not.toBeNull();
	expect(addressControlType(parsedRr!.control)).toBe('RR');
	expect(parsedRr!.pid).toBeUndefined();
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
