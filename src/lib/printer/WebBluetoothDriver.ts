// Web Bluetooth ESC/POS Driver with Chunked Transmission for 1-Click Silent Thermal Printing

const KNOWN_PRINTER_SERVICES = [
  '000018f0-0000-1000-8000-00805f9b34fb', // Standard Printer Service
  'e7810a71-73ae-499d-8c15-faa9aef0c3f2', // Posiflex / Star
  '49535343-fe7d-4ae5-8fa9-9fafd205e455', // ISSC Transparent
  '0000ffe0-0000-1000-8000-00805f9b34fb', // HC-05 / HM-10 Bluetooth Serial
  '0000ff00-0000-1000-8000-00805f9b34fb', // Generic Chinese 58mm/80mm
];

export class WebBluetoothDriver {
  private static device: any = null;
  private static characteristic: any = null;

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && 'bluetooth' in navigator;
  }

  static isConnected(): boolean {
    return Boolean(this.device?.gatt?.connected && this.characteristic);
  }

  static getDeviceName(): string | null {
    return this.device?.name || null;
  }

  static async connect(): Promise<boolean> {
    if (!this.isSupported()) {
      throw new Error(
        'Web Bluetooth is not supported on this browser. Please use Universal System Print (works with all printers).'
      );
    }

    try {
      const nav = navigator as any;
      if (!nav.bluetooth || typeof nav.bluetooth.requestDevice !== 'function') {
        throw new Error(
          'Web Bluetooth API is disabled in this browser. Please use Universal System Print (works with all printers paired in Windows/Android).'
        );
      }

      const device = await nav.bluetooth.requestDevice({
        acceptAllDevices: true,
        optionalServices: KNOWN_PRINTER_SERVICES,
      });

      this.device = device;
      const server = await device.gatt.connect();

      // Search services for writable characteristic
      for (const serviceUuid of KNOWN_PRINTER_SERVICES) {
        try {
          const service = await server.getPrimaryService(serviceUuid);
          const characteristics = await service.getCharacteristics();
          for (const char of characteristics) {
            if (char.properties.write || char.properties.writeWithoutResponse) {
              this.characteristic = char;
              break;
            }
          }
          if (this.characteristic) break;
        } catch {
          // continue checking other services
        }
      }

      if (!this.characteristic) {
        // Fallback: try querying all primary services
        const services = await server.getPrimaryServices();
        for (const s of services) {
          const chars = await s.getCharacteristics();
          for (const c of chars) {
            if (c.properties.write || c.properties.writeWithoutResponse) {
              this.characteristic = c;
              break;
            }
          }
          if (this.characteristic) break;
        }
      }

      if (!this.characteristic) {
        throw new Error('No writable ESC/POS print channel found on this Bluetooth device.');
      }

      return true;
    } catch (err: any) {
      if (err.name === 'NotFoundError' && (err.message?.includes('globally disabled') || err.message?.includes('disabled'))) {
        throw new Error(
          'Web Bluetooth API is disabled in this browser settings. Using Universal System Print instead (works with your Bluetooth printer!).'
        );
      }
      if (err.name === 'NotFoundError' && err.message?.includes('User cancelled')) {
        throw new Error('Bluetooth pairing cancelled.');
      }
      throw err;
    }
  }

  static async print(data: Uint8Array): Promise<boolean> {
    if (!this.isConnected()) {
      await this.connect();
    }

    if (!this.characteristic) {
      throw new Error('Bluetooth printer characteristic not ready.');
    }

    // Chunk data to 100 bytes with 20ms delay to prevent BLE MTU buffer overflow
    const CHUNK_SIZE = 100;
    for (let i = 0; i < data.length; i += CHUNK_SIZE) {
      const chunk = data.slice(i, i + CHUNK_SIZE);
      if (this.characteristic.properties.write) {
        await this.characteristic.writeValue(chunk);
      } else {
        await this.characteristic.writeValueWithoutResponse(chunk);
      }
      await new Promise(r => setTimeout(r, 20));
    }

    return true;
  }

  static disconnect() {
    if (this.device?.gatt?.connected) {
      this.device.gatt.disconnect();
    }
    this.device = null;
    this.characteristic = null;
  }
}
