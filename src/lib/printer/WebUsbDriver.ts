// WebUSB / WebSerial ESC/POS Driver for direct 1-click cable printing

export class WebUsbDriver {
  private static serialPort: any = null;
  private static usbDevice: any = null;
  private static endpointNumber: number | null = null;

  static isSupported(): boolean {
    return typeof navigator !== 'undefined' && ('serial' in navigator || 'usb' in navigator);
  }

  static async connect(): Promise<boolean> {
    const nav = navigator as any;

    // Prefer WebSerial for USB-Serial thermal printers (most common in TVS, Xprinter, Everycom)
    if ('serial' in nav) {
      try {
        const port = await nav.serial.requestPort();
        await port.open({ baudRate: 9600 });
        this.serialPort = port;
        return true;
      } catch (e) {
        console.warn('WebSerial request cancelled or failed, trying WebUSB...', e);
      }
    }

    // Try WebUSB
    if ('usb' in nav) {
      try {
        const device = await nav.usb.requestDevice({ filters: [] });
        await device.open();
        await device.selectConfiguration(1);
        await device.claimInterface(0);

        // Find OUT endpoint
        const iface = device.configuration.interfaces[0];
        const alternate = iface.alternates[0];
        const endpoint = alternate.endpoints.find((e: any) => e.direction === 'out');
        if (endpoint) {
          this.endpointNumber = endpoint.endpointNumber;
        }

        this.usbDevice = device;
        return true;
      } catch (err) {
        console.error('WebUSB connection failed:', err);
        throw err;
      }
    }

    throw new Error('Neither WebSerial nor WebUSB is supported or permitted on this browser.');
  }

  static async print(data: Uint8Array): Promise<boolean> {
    if (this.serialPort && this.serialPort.writable) {
      const writer = this.serialPort.writable.getWriter();
      await writer.write(data);
      writer.releaseLock();
      return true;
    }

    if (this.usbDevice && this.endpointNumber !== null) {
      await this.usbDevice.transferOut(this.endpointNumber, data);
      return true;
    }

    // Attempt to connect if not already connected
    await this.connect();
    return this.print(data);
  }

  static async disconnect() {
    if (this.serialPort) {
      await this.serialPort.close();
      this.serialPort = null;
    }
    if (this.usbDevice) {
      await this.usbDevice.close();
      this.usbDevice = null;
    }
  }
}
