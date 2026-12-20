/**
 * Results: packing the data files into a .zip in the browser, and uploading them through DataPipe.
 */

const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, n) =>
{
	for (let k = 0; k < 8; k++)
	{
		n = (n & 1) ? (n >>> 1) ^ 0xEDB88320 : n >>> 1;
	}
	return n >>> 0;
});

function crc32(bytes)
{
	let crc = 0xFFFFFFFF;
	for (let i = 0; i < bytes.length; i++)
	{
		crc = (crc >>> 8) ^ CRC_TABLE[(crc ^ bytes[i]) & 0xFF];
	}
	return (crc ^ 0xFFFFFFFF) >>> 0;
}

async function deflate(bytes)
{
	const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream("deflate-raw"));
	return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * Make a .zip file.
 *
 * @param {Array<{name: string, text: string}>} files - file names must be plain ASCII
 * @return {Promise<Blob>}
 */
export async function makeZip(files)
{
	const now = new Date();
	const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
	const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
	const parts = [];
	const directory = [];
	let offset = 0;

	for (const file of files)
	{
		const name = new TextEncoder().encode(file.name);
		const raw = new TextEncoder().encode(file.text);
		const packed = await deflate(raw);

		// the fields shared by the local header and the central directory entry
		const common = new DataView(new ArrayBuffer(26));
		common.setUint16(0, 20, true); // version needed
		common.setUint16(2, 0, true); // flags
		common.setUint16(4, 8, true); // deflate
		common.setUint16(6, time, true);
		common.setUint16(8, date, true);
		common.setUint32(10, crc32(raw), true);
		common.setUint32(14, packed.length, true);
		common.setUint32(18, raw.length, true);
		common.setUint16(22, name.length, true);
		common.setUint16(24, 0, true); // no extra field

		const tail = new DataView(new ArrayBuffer(14)); // comment, disk, attributes: all 0
		tail.setUint32(10, offset, true);

		parts.push(Uint8Array.of(0x50, 0x4B, 3, 4), common.buffer, name, packed);
		directory.push(Uint8Array.of(0x50, 0x4B, 1, 2, 20, 0), common.buffer, tail.buffer, name);
		offset += 30 + name.length + packed.length;
	}

	const directorySize = directory.reduce((sum, part) => sum + part.byteLength, 0);
	const end = new DataView(new ArrayBuffer(22));
	end.setUint32(0, 0x06054B50, true);
	end.setUint16(8, files.length, true);
	end.setUint16(10, files.length, true);
	end.setUint32(12, directorySize, true);
	end.setUint32(16, offset, true);
	return new Blob([...parts, ...directory, end.buffer], { type: "application/zip" });
}

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Upload one text file through DataPipe, trying up to four times. Throws if it could not be saved. */
async function uploadOne(file, { dataPipeUrl, dataPipeId })
{
	let reason = "";
	for (let attempt = 0; attempt < 4; attempt++)
	{
		if (attempt > 0)
		{
			await wait(1500 * 2 ** (attempt - 1));
		}
		try
		{
			const response = await fetch(dataPipeUrl, {
				method: "POST",
				headers: { "Content-Type": "application/json", "Accept": "*/*" },
				body: JSON.stringify({ experimentID: dataPipeId, filename: file.name, data: file.text }),
				signal: AbortSignal.timeout(60000)
			});
			if (response.ok) // 201 saved, 202 queued: both count as received
			{
				return;
			}
			const answer = await response.text();
			// an earlier attempt got through although its answer was lost
			if (attempt > 0 && answer.includes("FILE_EXISTS"))
			{
				return;
			}
			reason = `${response.status} ${answer.slice(0, 200)}`;
			if (response.status >= 400 && response.status < 500 && response.status !== 429)
			{
				break; // refused: trying again gives the same answer
			}
		}
		catch (error)
		{
			reason = String(error && error.message || error);
		}
	}
	throw new Error(`${file.name}: ${reason}`);
}

/** Upload the files not uploaded yet; marks each with uploaded = true. */
export async function uploadAll(files, settings)
{
	for (const file of files)
	{
		if (!file.uploaded)
		{
			await uploadOne(file, settings);
			file.uploaded = true;
		}
	}
}
