const fs = require('node:fs');

// 磁盘空间不足等情况下单次 write 可能只写入一部分，调用方只能在整段完成后推进计数。
function writeAll(fd, bytes, position = null) {
  let offset = 0;
  while (offset < bytes.length) {
    const written = fs.writeSync(
      fd,
      bytes,
      offset,
      bytes.length - offset,
      position === null ? null : position + offset,
    );
    if (!written) throw new Error('Incomplete file write');
    offset += written;
  }
}

module.exports = { writeAll };
