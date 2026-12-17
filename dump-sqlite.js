const path = require('node:path');
const fs = require('node:fs');

// Path to the SQLite database
const dbPath = 'C:\\Users\\mohid\\AppData\\Roaming\\flowpos-desktop\\flowpos.sqlite3';

// Check if the database file exists
if (!fs.existsSync(dbPath)) {
    console.error('Database file not found:', dbPath);
    process.exit(1);
}

console.log('Reading SQLite database from:', dbPath);
console.log('File size:', fs.statSync(dbPath).size, 'bytes');

// Try to read and parse the SQLite file
// SQLite header structure:
// Bytes 0-15: "SQLite format 3\0"
// Bytes 16-17: Page size (big-endian)
// etc.

const fd = fs.openSync(dbPath, 'r');
const headerBuffer = Buffer.alloc(100);
fs.readSync(fd, headerBuffer, 0, 100, 0);

// Parse SQLite header
const magic = headerBuffer.slice(0, 16).toString('utf8');
console.log('\n=== SQLite Header ===');
console.log('Magic string:', magic);

const pageSize = headerBuffer.readUInt16BE(16);
console.log('Page size:', pageSize);

const writeMode = headerBuffer[18] === 1 ? 'WAL' : 'DELETE';
console.log('Write mode:', writeMode);

// Check for WAL file
const walPath = dbPath + '-wal';
if (fs.existsSync(walPath)) {
    console.log('WAL file exists:', walPath, '(' + fs.statSync(walPath).size + ' bytes)');
}

// Check for SHM file
const shmPath = dbPath + '-shm';
if (fs.existsSync(shmPath)) {
    console.log('SHM file exists:', shmPath, '(' + fs.statSync(shmPath).size + ' bytes)');
}

fs.closeSync(fd);

// Now try to use node:sqlite if available
try {
    const { DatabaseSync, backup } = require('node:sqlite');
    console.log('\n=== Using node:sqlite native module ===\n');

    const db = new DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL');

    // Get list of tables
    const tables = db.prepare(
        `SELECT name FROM sqlite_master WHERE type='table' ORDER BY name`
    ).all();

    console.log('Tables found:', tables.map(t => t.name).join(', '));
    console.log('');

    // For each table, get the data
    for (const table of tables) {
        const tableName = table.name;
        console.log(`\n=== Table: ${tableName} ===`);

        try {
            const columns = db.prepare(`PRAGMA table_info(${tableName})`).all();
            console.log('Columns:', columns.map(c => c.name).join(', '));

            const rows = db.prepare(`SELECT * FROM ${tableName}`).all();
            console.log(`Row count: ${rows.length}`);

            if (rows.length > 0) {
                // Print first few rows
                const displayRows = rows.slice(0, 5);
                for (const row of displayRows) {
                    const rowStr = Object.entries(row)
                        .map(([k, v]) => `${k}=${v}`)
                        .join(', ');
                    console.log('  ', rowStr);
                }
                if (rows.length > 5) {
                    console.log('  ... (' + (rows.length - 5) + ' more rows)');
                }
            }
        } catch (err) {
            console.log('Error reading table:', err.message);
        }
    }

    db.close();
    console.log('\n=== Database dump complete ===');

} catch (err) {
    console.log('\nNative sqlite module not available, falling back to raw file analysis...');
    console.log('Error:', err.message);

    // Try alternative approach with sqlite3 CLI if available
    console.log('\nYou can dump the database using:');
    console.log('  sqlite3 "' + dbPath + '" ".dump"');
}