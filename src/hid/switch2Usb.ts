import { SWITCH2_PRO_PID } from './switch2Layout.js';

// Commands go over the vendor bulk interface. The OS retains the HID interface
// for input and rumble. Keep the WebUSB surface private and dependency-free.
interface SwitchUsbDevice {
  vendorId: number;
  productId: number;
  configuration?: { interfaces: {
    interfaceNumber: number;
    alternate: {
      interfaceClass: number;
      endpoints: { type: string; direction: string; endpointNumber: number }[];
    };
  }[] };
  open(): Promise<void>;
  selectConfiguration(value: number): Promise<void>;
  claimInterface(index: number): Promise<void>;
  transferOut(endpoint: number, data: Uint8Array): Promise<{ status: string; bytesWritten: number }>;
  transferIn(endpoint: number, size: number): Promise<{ status: string; data?: DataView }>;
  close(): Promise<void>;
  forget?(): Promise<void>;
}

interface SwitchUsb {
  requestDevice(options: { filters: { vendorId: number; productId: number }[] }): Promise<SwitchUsbDevice>;
  getDevices?(): Promise<SwitchUsbDevice[]>;
}

const filter = { vendorId: 0x057e, productId: SWITCH2_PRO_PID };
const matchesPro = (device: typeof filter) =>
  device.vendorId === filter.vendorId && device.productId === filter.productId;

// Only on explicit removal after reconnect. HID has no serial number to
// disambiguate multiple controllers, so never revoke an arbitrary grant.
export async function forgetReconnectedUsb(device: HIDDevice): Promise<void> {
  const usb = (navigator as Navigator & { usb?: SwitchUsb }).usb;
  if (!usb?.getDevices) return;
  const granted = (await usb.getDevices()).filter(matchesPro);
  if (granted.length !== 1) return;
  const hid = (await navigator.hid.getDevices()).filter(matchesPro);
  if (hid.length === 1 && hid[0] === device) await granted[0].forget?.();
}

// Session-only feature selection, output setup and unified report streaming.
// No pairing, flash writes, LEDs or changes to the HID interface.
const init: [number, number, number[]][] = [
  [7, 1, []],
  [12, 2, [0x27, 0, 0, 0]],
  [17, 1, []],
  [10, 8, [1, 255, 255, 255, 255, 255, 255, 255, 255, 0x35, 0, 0x46, 0, 0, 0, 0, 0, 0, 0, 0]],
  [12, 4, [0x27, 0, 0, 0]],
  [1, 12, []],
  [1, 1, []],
  [3, 10, [5, 0, 0, 0]],
  [3, 13, [1, 0, 255, 255, 255, 255, 255, 255]],
  [12, 4, [0x27, 0, 0, 0]],
];

export async function startSwitch2Usb(
  connected: () => boolean,
  registerForget: (forget: () => Promise<void>) => void
): Promise<boolean> {
  const usb = (navigator as Navigator & { usb?: SwitchUsb }).usb;
  if (!usb) throw new Error('WebUSB is unavailable');
  const device = await usb.requestDevice({ filters: [filter] });
  if (!matchesPro(device) || !connected()) return false;
  if (device.forget) registerForget(device.forget.bind(device));

  let expired = false;
  const check = () => {
    if (expired || !connected()) throw new Error('Switch 2 Pro USB session ended');
  };
  const configure = async () => {
    if (!device.configuration) await device.selectConfiguration(1);
    check();
    const vendor = device.configuration?.interfaces.find(i => i.interfaceNumber === 1 && i.alternate.interfaceClass === 0xff);
    const pipes = vendor?.alternate.endpoints.filter(e => e.type === 'bulk');
    const tx = pipes?.find(e => e.direction === 'out');
    const rx = pipes?.find(e => e.direction === 'in');
    if (!vendor || !tx || !rx) throw new Error('Switch 2 Pro USB interface unavailable');
    await device.claimInterface(vendor.interfaceNumber);
    for (const [cmd, sub, payload] of init) {
      check();
      const packet = new Uint8Array([cmd, 0x91, 0, sub, 0, payload.length, 0, 0, ...payload]);
      const result = await device.transferOut(tx.endpointNumber, packet);
      if (result.status !== 'ok' || result.bytesWritten !== packet.length) throw new Error('USB transfer failed');
      for (let attempt = 0; ; attempt++) {
        check();
        const { status, data } = await device.transferIn(rx.endpointNumber, 512);
        if (status !== 'ok' || !data || data.byteLength < 8) throw new Error('Invalid USB reply');
        if (data.getUint8(0) === cmd && [1, 4].includes(data.getUint8(1)) && data.getUint8(3) === sub) {
          if (![0xf8, 0x78].includes(data.getUint8(5))) throw new Error('USB request rejected');
          break;
        }
        if (attempt === 7) throw new Error('No matching USB reply');
      }
    }
    return true;
  };

  await device.open();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    check();
    return await Promise.race([
      configure(),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Switch 2 Pro USB timeout')), 3000);
      }),
    ]);
  } finally {
    expired = true;
    clearTimeout(timer);
    // close() cancels pending transfers and releases the claimed interface, including on timeout.
    await device.close().catch(() => {});
  }
}
