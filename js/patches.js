/**
 * Mean colour of 172 small squares of skin, the input of rppg_hrv_core_v4.py (its skin_patches function).
 * The pulse itself is calculated offline.
 */
const PATCHES = [
	1, 2, 3, 4, 5, 6, 8, 9, 19, 20, 35, 36, 44, 45, 47, 48, 49, 50, 51, 57,
	59, 60, 64, 69, 75, 79, 92, 94, 97, 98, 99, 100, 101, 102, 108, 111, 114, 115, 117, 118,
	119, 120, 121, 122, 124, 125, 126, 129, 131, 134, 141, 142, 151, 164, 165, 166, 167, 168, 174, 186,
	187, 188, 193, 194, 195, 196, 197, 198, 200, 201, 202, 203, 204, 205, 206, 207, 209, 212, 216, 217,
	218, 219, 220, 228, 229, 235, 236, 237, 238, 239, 240, 241, 242, 248, 250, 265, 266, 274, 275, 277,
	278, 279, 280, 281, 287, 289, 290, 294, 299, 305, 309, 322, 326, 327, 328, 329, 330, 331, 337, 340,
	343, 344, 346, 347, 348, 349, 350, 351, 353, 354, 355, 358, 360, 363, 370, 371, 391, 392, 393, 399,
	410, 411, 412, 416, 417, 418, 419, 420, 421, 422, 423, 424, 425, 426, 427, 429, 430, 432, 434, 436,
	437, 438, 439, 440, 455, 456, 457, 458, 459, 460, 461, 462
];
const HALF_RATIO = 0.035; // half a side, as a share of the face width
const MIN_VALID = 0.6; // with fewer squares inside the picture, the frame counts as missing
export const PATCH_SCALE = 250; // stored as whole numbers: colour x 250; 65535 = missing

/** Python's round(): halves go to the even number. */
function round(x)
{
	const r = Math.round(x);
	return (r - x === 0.5 && r % 2 !== 0) ? r - 1 : r;
}

/**
 * @param {Uint8ClampedArray} px - RGBA pixels of the whole frame
 * @param {Array<{x: number, y: number}>} landmarks - MediaPipe face landmarks, 0-1
 * @return {Uint16Array|null} 172 x RGB, or null if the frame cannot be used
 */
export function skinPatches(px, w, h, landmarks)
{
	let x0 = Infinity, x1 = -Infinity;
	for (let i = 0; i < 468; i++)
	{
		x0 = Math.min(x0, landmarks[i].x);
		x1 = Math.max(x1, landmarks[i].x);
	}
	const faceWidth = (x1 - x0) * w;
	if (!(faceWidth >= 30))
	{
		return null;
	}
	const half = Math.max(3, round(HALF_RATIO * faceWidth));
	const area = (2 * half + 1) ** 2;
	const out = new Uint16Array(PATCHES.length * 3).fill(65535);
	let valid = 0;
	PATCHES.forEach((id, p) =>
	{
		const cx = round(landmarks[id].x * w), cy = round(landmarks[id].y * h);
		if (cx - half < 0 || cx + half >= w || cy - half < 0 || cy + half >= h)
		{
			return;
		}
		let r = 0, g = 0, b = 0;
		for (let y = cy - half; y <= cy + half; y++)
		{
			for (let k = 4 * (y * w + cx - half), end = k + 4 * (2 * half + 1); k < end; k += 4)
			{
				r += px[k];
				g += px[k + 1];
				b += px[k + 2];
			}
		}
		out[3 * p] = Math.round(r / area * PATCH_SCALE);
		out[3 * p + 1] = Math.round(g / area * PATCH_SCALE);
		out[3 * p + 2] = Math.round(b / area * PATCH_SCALE);
		valid++;
	});
	return (valid >= MIN_VALID * PATCHES.length) ? out : null;
}

/** Whole numbers (0-65535) as text. */
export function pack(numbers)
{
	return btoa(String.fromCharCode(...new Uint8Array(numbers.buffer)));
}
