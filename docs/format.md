# Signal map format (mapcan, v2)

A signal map is a single YAML file, and every document and code artifact is generated from it.
The format is defined by the JSON Schema in
[`schema/mapcan.schema.json`](../schema/mapcan.schema.json), published with each release at
`https://ordu1453.github.io/mapcan/schema/v2.json` (a file included by a map:
`https://ordu1453.github.io/mapcan/schema/part-v2.json`; format version 1: `…/v1.json`,
`…/part-v1.json`). An editor with a YAML language server (VS Code with the Red Hat *YAML* extension, JetBrains IDEs, Neovim, Zed, Helix) completes field
names and underlines errors as you type when it knows the schema of a file:

- **The mapcan extension for VS Code** gives it to every map and included file by itself.
- **A file named `*.mapcan.yaml`** gets it from [SchemaStore](https://www.schemastore.org), which
  these editors read, with nothing in the file.
- **Any file** gets it from this line at its top, which new maps and copies of the examples have:

  ```yaml
  # yaml-language-server: $schema=https://ordu1453.github.io/mapcan/schema/v2.json
  ```

`mapcan schema -o schema.json` writes the schema anywhere you need it, for an editor with no network.

## Conventions

| Topic | Rule |
|---|---|
| Byte numbering | Starts at 0 |
| Bit numbering | `lsb0`: bit 0 is the least significant bit of byte 0; bit `N` is in byte `N div 8` at position `N mod 8` |
| Signal position | `start_bit` is the position of the **least significant** bit of the value |
| Physical value | `physical = raw * factor + offset` |
| Numbers | Decimal or `0x…`; use a decimal point (`0.1`, not `0,1`) |
| Names | Latin letters, digits and `_` (valid C/Python identifiers). The naming style is set in `lint` |
| Units in keys | A time carries its unit in the key (`cycle_ms`). Other quantities have one fixed unit stated in the field's description: bit rates in bit/s (`bitrate`), lengths in bytes (`length`, `byte_length`) or bits (`bit_length`) |
| Raw and physical values | A key holding a raw (unscaled) value ends in `_raw`; every other value of a signal is physical: `physical = raw * factor + offset` |

The numbering is stated explicitly by `document.bit_numbering: lsb0` and printed in every
document.

## File structure

```yaml
mapcan: 2                 # format version (required; see Versioning and compatibility)
document: {...}           # metadata and revision history
include: [common.yaml]    # included files (optional, see below)
lint: {...}               # style rules (optional)
value_tables: {...}       # named value tables (optional, see below)
buses: [...]              # one or more buses
```

### `document`

| Field | Type | Description |
|---|---|---|
| `title` | text | Document title (required) |
| `subtitle` | text | Subtitle |
| `version` | string | Map version: `MAJOR.MINOR` or `MAJOR.MINOR.PATCH`, numbers only (default `0.1`). With a `history` it is the version of its latest entry and is not written. Another form is the warning `version-format`; a device can send the version in a frame (see [Map version in a frame](#map-version-in-a-frame)). Write `"2.0"` in quotes: YAML reads a bare `2.0` as a number |
| `date` | date `YYYY-MM-DD` | Release date. With a `history` it is the date of its latest entry and is not written |
| `author`, `organization` | string | |
| `language` | ISO 639-1 code | Default document language (required): `ru`, `en`, `de`…; `--lang` overrides it at export. Document labels (table headings and so on) exist in Russian and English; other languages get the English ones, and units their international symbols |
| `bit_numbering` | `lsb0` | Explicit statement of the bit numbering |
| `print` | object | Print details of the title page and the title block, read by the PDF templates (below). Formerly written directly in `document` |
| `history` | list | `{version, date, author, github, changes: [text, ...]}`, the latest entry first; `github` is the author's GitHub user name. The latest entry gives the document's version and date |

`document.print`: details that templates print, not part of the network:

| Field | Type | Description |
|---|---|---|
| `logo` | path | Company logo (PNG/JPG/SVG/GIF/WEBP), relative to the map file |
| `designation`, `litera`, `city` | string | Document designation, letter and city for the GOST template |
| `signatures` | object | `{developed, checked, tech_control, norm_control, approved}`: title block signatures |
| `approve`, `agree` | `{position, name}`, list | "Approved" (УТВЕРЖДАЮ) and "Agreed" (СОГЛАСОВАНО) blocks on the title page |

**Text** fields accept a string or an object with translations: `{en: "State", ru: "Состояние"}`.
Keys are ISO 639-1 language codes (`de`, `fr`…). Documents use the translation for the selected language; without it, the document language (`document.language`), then English, then any other.

### Text fields

Buses, devices, frames and signals use the same keys for their texts, with the same meaning:

| Key | Meaning | Where it is shown |
|---|---|---|
| `name` | Identifier | Generated code, DBC, references (`sender`, `receivers`) |
| `title` | Name for people, in normal case ("States", "Battery voltage") | Editor tree, headings in documents |
| `description` | What it is and what for | Documents, comments in generated code, DBC |
| `comment` | A note or caveat (frames and signals) | Documents ("Note:"), DBC after the description |
| `short` | Device abbreviation ("BMS") | Document tables, editor tree before the name |

Without `description`, documents and code comments use `title`.

See [templates.md](templates.md) for how the document details are laid out in PDF.

### `lint`

```yaml
lint:
  signal_name: snake_case     # snake_case | UPPER_SNAKE | camelCase | PascalCase | any
  frame_name: snake_case
  device_name: snake_case
  value_name: UPPER_SNAKE
  disable: [missing-description]   # turn rules off by code
```

### Bus (`buses[]`)

| Field | Description |
|---|---|
| `name` | Bus identifier (used for DBC and C file names) |
| `title` | Name for people ("Powertrain CAN"); without it, `missing-title` is reported |
| `description` | What the bus is for |
| `connector` | Connector or harness of the bus (`X3, pins 4–5`), shown in documents. Formerly `interface`. The CAN adapter and channel (`can0`, `PCAN_USBBUS1`) depend on the workstation and are not part of the map |
| `bitrate` | Bit rate, bit/s (of the arbitration phase on CAN FD) |
| `sample_point` | Sample point of `bitrate`, percent of the bit time (`87.5`). Shown in documents |
| `protocol` | Required. `canopen`: IDs are computed from the function code and `node_id`; `j1939`: from the PGN, priority and device address; `can`: IDs are set explicitly |
| `fd` | `true` for CAN FD (frames up to 64 bytes) |
| `data_bitrate` | CAN FD: bit rate of the data phase, bit/s (`2000000`): the data field of frames with BRS is sent at it. Used in the `bus-load` estimate, shown in documents and as `<BUS>_DATA_BITRATE` in C. DBC keeps the nominal bit rate only |
| `data_sample_point` | CAN FD: sample point of the data phase, percent (`75`) |
| `brs` | CAN FD: bit rate switch (BRS) of the frames by default, `true` if omitted. Set `false` when the nodes or the wiring cannot handle the data phase bit rate |
| `frames` | Frames whose sender is outside the map, with the receiving devices in `receivers`; also the CANopen broadcast frames (`nmt`, `sync`, `time`) |
| `objects` | CANopen: dictionary objects every device of the bus has (see [Object dictionary](#object-dictionary)) |
| `devices` | Devices |

### Device (`devices[]`)

| Field | Description |
|---|---|
| `name` | Identifier (`imd`) |
| `short` | Abbreviation (`BMS`) |
| `title` | Full name ("Battery management system"); without it, `missing-title` is reported |
| `node_id` | CANopen node address (1..127) |
| `address` | J1939 source address (0..253) |
| `description` | What the device is |
| `objects` | CANopen: the device's own dictionary objects, in any object area (see [Object dictionary](#object-dictionary)) |
| `frames` | The device's frames: those it transmits, plus the CANopen RX frames whose ID depends on its address (see [Sender and receivers](#sender-and-receivers)) |

### Frame (`frames[]`)

| Field | Description |
|---|---|
| `name` | Frame identifier (unique on the bus) |
| `title` | Name for people ("States") |
| `description` | What the frame carries |
| `canopen` | CANopen function of the frame (CiA 301): `nmt`, `sync`, `emcy`, `time`, `pdo_tx1..4`, `pdo_rx1..4`, `sdo_tx`, `sdo_rx`, `heartbeat`. Omitted: not a CANopen service frame, the ID is explicit. Only on CANopen buses. Formerly `type` (`raw` = omitted) |
| `id` | Explicit CAN ID (required on `can` buses; on CANopen and J1939 it overrides the computed ID) |
| `pgn`, `priority`, `destination` | J1939: parameter group number, priority 0..7 (default 6), destination address for PDU1 (default 0xFF) |
| `receivers` | Names of the bus devices that receive the frame |
| `sender` | Name of the bus device that transmits the frame when it is not the owner: the device then receives the frame (a node's PDO RX sent by the master). If omitted, a frame of a device is sent by the device itself (a CANopen RX function: from outside the map), and a frame of the bus from outside the map |
| `extended` | 29-bit ID |
| `brs` | CAN FD: bit rate switch (BRS), the data field is sent at the data phase bit rate. If omitted, the bus `brs` applies. Written to DBC as the `CANFD_BRS` attribute |
| `length` | Data length, bytes (formerly `dlc`: the DLC on the bus is the code of this length). Required, except for CANopen service frames, which take the CiA 301 length of their function when it is omitted: NMT 2, SYNC 0, TIME 6, Heartbeat 1, SDO 8. On a J1939 bus up to 1785 bytes (see [Transport protocol](#transport-protocol)) |
| `direction` | Deprecated (`direction-deprecated`): the direction follows from the CANopen function and `sender`, see [Sender and receivers](#sender-and-receivers). Still read; `mapcan migrate` removes it |
| `cycle_ms` | Cyclic transmission period, ms |
| `trigger` | Transmission on `event` or `on_request`. `event` together with `cycle_ms`: every period and at once on an event (DBC `CyclicAndSpontaneous`); `on_request` cannot be combined with `cycle_ms` |
| `inhibit_ms` | Minimum time between two transmissions, ms (inhibit time): the frame is not sent again sooner. May be fractional (CANopen counts it in 0.1 ms). DBC `GenMsgDelayTime` (whole ms, rounded up), the inhibit time of a TPDO in EDS, `<FRAME>_INHIBIT_US` in C and `<FRAME>_INHIBIT_MS` in Python; shown in documents next to the transmission |
| `timeout_ms` | Receive timeout, ms: when the frame has not arrived for this long, the receivers treat its data as lost (usually a few periods, e.g. 3 × `cycle_ms`). Shown in documents next to the transmission, written to code as `<FRAME>_TIMEOUT_MS` |
| `signals` | Signals |
| `sdo` | SDO exchanges (for `sdo_tx`/`sdo_rx`) |
| `comment` | A note or caveat (see [Text fields](#text-fields)) |

CANopen ID computation:

| Type | ID |
|---|---|
| `nmt` | `0x000` |
| `sync` | `0x080` |
| `emcy` | `0x080 + node_id` |
| `time` | `0x100` |
| `pdo_tx1` / `pdo_rx1` | `0x180` / `0x200` `+ node_id` |
| `pdo_tx2` / `pdo_rx2` | `0x280` / `0x300` `+ node_id` |
| `pdo_tx3` / `pdo_rx3` | `0x380` / `0x400` `+ node_id` |
| `pdo_tx4` / `pdo_rx4` | `0x480` / `0x500` `+ node_id` |
| `sdo_tx` / `sdo_rx` | `0x580` / `0x600` `+ node_id` |
| `heartbeat` | `0x700 + node_id` |

### Signal (`signals[]`)

| Field | Description |
|---|---|
| `name` | Identifier (unique within the frame, together with flag names) |
| `title` | Name for people ("Battery voltage") |
| `description` | What the signal means |
| `encoding` | Required: `number`, `enum`, `bitfield` or `bytes` (see [Encodings](#encodings)) |
| `charset` | `bytes`: the field is text in this character encoding, `ascii`, `utf-8` or `latin-1`. Without it the field is a byte array |
| `terminator` | Text (`bytes` with `charset`): the byte that ends a shorter text and fills the rest of the field: a number (`0x00`) or one character (`"*"`, as in J1939 text parameters). Without it the text fills the field and unused bytes are 0x00 |
| `start_bit` + `bit_length` | Canonical position |
| `byte` [+ `bit`] + `byte_length` \| `bit_length` | Shorthand position (see below) |
| `byte_order` | `little_endian` (default) or `big_endian`. CANopen and J1939 carry little-endian data, so the editors offer the field only on other buses (or when it is set), and validation warns about a big-endian signal there (`byte-order-protocol`) |
| `representation` | `number`: how the raw value is read as a number: `unsigned` (default), `twos_complement` (the usual signed integer), `ones_complement`, `sign_magnitude`, or `float` (IEEE 754, see [Floating point](#floating-point)). Generated C and Python code packs and unpacks the value in this representation; ones' complement and sign-magnitude have a symmetric range (−127…127 for 8 bits). DBC stores two's complement only, so the export warns about those two. Formerly `signed` + `signed_code` |
| `values` | Value table: `{0: NO_DATA, 1: {name: OK, description: "normal"}}` |
| `value_format` | `dec` \| `hex`: how values are shown in documents |
| `flags` | Bit field flags: `{bit, bit_length: 1, name, description, values, multiplexer}`; `bit` is the offset from the least significant bit of the field |
| `factor`, `offset`, `unit`, `min`, `max` | Physical conversion and range (in physical units) |
| `multiplexer` | `true` for the multiplexer selector signal |
| `mux` | Selector value (or list of values) for which the signal is present |
| `initial` | Default value in physical units (`…_INITIAL_RAW` in C, `GenSigStartValue` in DBC) |
| `source` | An integer `number`: the signal always carries a value from the map: `map_version.major`, `map_version.minor`, `map_version.patch` or `layout_crc32` (see [Map version in a frame](#map-version-in-a-frame)). Replaces `initial` |
| `invalid_raw` | An integer `number`: raw values that carry no value (see [Values without a value](#values-without-a-value)): `0xFF`, a list, ranges `0xFF00..0xFFFF`, or `{not_available: …, error: …}`. Formerly `invalid` |
| `index`, `subindex` | CANopen dictionary object mapped into the PDO (see [EDS](#eds)) |
| `spn` | J1939 suspect parameter number (SAE J1939-71), 0..524287. Shown in documents, written to DBC as the `SPN` signal attribute and to code as `<FRAME>_<SIGNAL>_SPN` |
| `comment` | A note or caveat (see [Text fields](#text-fields)) |

#### Encodings

`encoding` says how the bits are read, and which value fields apply:

| `encoding` | Meaning | Value fields |
|---|---|---|
| `number` | A number. Without `factor` and `offset` it is the integer as is; with them a physical value `raw * factor + offset`, with `_phys` helpers in generated code. `representation: float` makes it IEEE 754 (see [Floating point](#floating-point)) | `representation`, `factor`, `offset`, `unit`, `min`, `max`, `invalid_raw`, `initial`, `source` |
| `enum` | Value from the `values` table: unsigned values; a value that means "no data" is an entry of the table | `values`, `value_format`, `initial` |
| `bitfield` | Set of flags | `flags` |
| `bytes` | Byte array; with `charset`, text (VIN, software identification): whole bytes from a byte boundary, `str` in Python, a `char` array in C (not NUL-terminated when the text fills it); DBC has no text type and gets a byte array | `charset`, `terminator` |

A field that does not apply is an error (`encoding-field`). So is `invalid_raw` or `source` on a floating-point
number, and `terminator` on bytes without `charset`.

The length (`bit_length` or `byte_length`) is required, except for a floating-point number: 32 bits unless
`bit_length: 64` is given.

#### Values without a value

`invalid_raw` lists raw values that do not carry a value. A number or a list means "not
available"; a range is written as a string `lo..hi`. Values can also be given by meaning, as in
SAE J1939-71:

```yaml
- name: engine_speed
  encoding: number
  byte: 3
  byte_length: 2
  factor: 0.125
  unit: rpm
  invalid_raw: {not_available: [0xFF00..0xFFFF], error: [0xFE00..0xFEFF]}
```

| Meaning | |
|---|---|
| `not_available` | The sender has no value (the parameter is not supported or not ready) |
| `error` | The sender has the parameter but reports a fault in it |

The values of a signed signal (`representation` other than `unsigned`) may be written either as
signed numbers or as their bits: of an 8-bit `twos_complement` signal, `0xFF` is the same as `-1` and
`0x80..0x8F` the same as `-128..-113`. Values from 2^(n−1) to 2^n−1 of an n-bit signal are read as
bits in the signal's representation; documents and generated code show the signed values.

Documents list both. Generated C has `<frame>_<signal>_is_not_available(raw)` and
`<frame>_<signal>_is_error(raw)`, and a single "not available" value is also
`<FRAME>_<SIGNAL>_INVALID_RAW`; the Python module has the same functions. DBC has one invalid value
per signal: the first "not available" one is written.

#### Map version in a frame

A device can tell which map it was built from, so a tester or another node sees a mismatch at once.
Give the signals of such a frame a `source` instead of a value:

```yaml
- name: vcu_map_info
  id: 0x7F0
  length: 7
  trigger: on_request
  signals:
    - {name: map_major, encoding: number, byte: 0, byte_length: 1, source: map_version.major}
    - {name: map_minor, encoding: number, byte: 1, byte_length: 1, source: map_version.minor}
    - {name: map_patch, encoding: number, byte: 2, byte_length: 1, source: map_version.patch}
    - {name: map_layout_crc, encoding: number, byte: 3, byte_length: 4, source: layout_crc32}
```

| `source` | Value |
|---|---|
| `map_version.major`, `.minor`, `.patch` | The numbers of `document.version` (`1.4` has patch 0) |
| `layout_crc32` | CRC-32 of the frame layouts of the whole map (32 bits) |

The value is the signal's initial value in generated code (`…_INITIAL_RAW` in C, the field's
default in Python, `GenSigStartValue` in DBC), so firmware built from the map sends it without code of
its own. Every C header also has `<BUS>_MAP_VERSION_MAJOR`, `_MINOR`, `_PATCH` and `<BUS>_MAP_LAYOUT_CRC32`
(after the `--prefix`), and every Python module `MAP_VERSION` and `MAP_LAYOUT_CRC32`, for a receiver to
compare with.

The version is raised by people; the layout CRC changes by itself when the bits on the bus change,
so it also catches a change released under the old version. It covers, for every frame, the ID
(and whether it is 29-bit), the length and CAN FD; for every signal, the position, byte order,
representation, encoding, factor, offset and multiplexing. Names, texts, units, value tables,
ranges, the order of the nodes in the file and the values of `source` signals do not change it.

A value that does not fit in the signal, a version that is not numeric, or `initial` next to
`source` is the error `source-value`.

#### Floating point

`encoding: number` with `representation: float` is IEEE 754, 32 bits (default) or 64 bits
(`bit_length: 64`), in either byte order. `factor` and `offset` are allowed. In C the field is a `float` or `double`; in DBC the signal is
marked as float.

```yaml
- {name: pack_voltage, byte: 0, encoding: number, representation: float, unit: V}
- {name: timestamp, byte: 0, encoding: number, representation: float, bit_length: 64, unit: s}
```

#### Shorthand position

| Shorthand | Equivalent |
|---|---|
| `byte: 2, byte_length: 1` | `start_bit: 16, bit_length: 8` |
| `byte: 1, byte_length: 2` | `start_bit: 8, bit_length: 16` |
| `byte: 1, bit: 3, bit_length: 1` | `start_bit: 11, bit_length: 1` |
| `byte: 2, bit: 4, bit_length: 4` | `start_bit: 20, bit_length: 4` |
| `byte: 1, byte_length: 2, byte_order: big_endian` | `start_bit: 16, bit_length: 16`, most significant byte in byte 1 |

`start_bit` cannot be combined with `byte`/`bit`, and `bit_length` cannot be combined with
`byte_length`.

Both notations are valid. The editors (the forms and bit layouts of the web editor and VS Code,
`mapcan import dbc`) write one of them, whichever field or drag changed the position: the shorthand
when the signal takes whole bytes from a byte boundary (`byte` + `byte_length`) or fits in one byte
(`byte` + `bit` + `bit_length`), and `start_bit` + `bit_length` otherwise. A length the encoding
implies (32 bits of a float) and `bit: 0` stay omitted where they were.
`mapcan fmt --check` notes the positions written otherwise, without failing.

#### Big-endian

For `big_endian` (Motorola) signals, `start_bit` is also the position of the least significant
bit. From there the value runs towards the most significant bits of that byte and continues from
bit 0 of the *previous* byte. With the `byte:` shorthand you give the first (most significant)
byte of the field, the way it is usually read in a table.

#### Multiplexing

```yaml
signals:
  - name: parse_type
    encoding: enum
    byte: 0
    bit: 0
    bit_length: 1
    multiplexer: true
    values: {0: VOLTAGES, 1: TEMPERATURES}
  - {name: voltage_data,     byte: 1, byte_length: 7, encoding: bytes, mux: 0}
  - {name: temperature_data, byte: 1, byte_length: 7, encoding: bytes, mux: 1}
```

Signals with different `mux` values may occupy the same bits; this is not an overlap. A signal
without `mux` is present for every selector value.

The selector can also be a field of a bit field: `multiplexer: true` on the flag. The bit field itself
then has no `mux`. In DBC the field is the multiplexer signal; the generated code reads it from the bit field.

```yaml
signals:
  - name: status
    encoding: bitfield
    byte: 0
    byte_length: 1
    flags:
      - {name: ready, bit: 0}
      - {name: page, bit: 4, bit_length: 2, multiplexer: true, values: {0: VOLTAGES, 1: TEMPERATURES}}
  - {name: voltage_data,     byte: 1, byte_length: 7, encoding: bytes, mux: 0}
  - {name: temperature_data, byte: 1, byte_length: 7, encoding: bytes, mux: 1}
```

### Protocols and CAN IDs

| `protocol` | How the ID is obtained |
|---|---|
| `canopen` | From the frame's `canopen` function and the device `node_id` (see the table above); `id` overrides it |
| `j1939` | 29 bits: `priority << 26 \| PGN << 8 \| address`. For PDU1 (PF < 240) the low byte of the PGN is replaced by `destination` |
| `can` | Explicit `id` only; `extended: true` for a 29-bit ID; `fd: true` on the bus for CAN FD |

J1939 example:

```yaml
buses:
  - name: j1939
    protocol: j1939
    bitrate: 250000
    devices:
      - name: engine
        address: 0x00
        frames:
          - name: eec1
            pgn: 0xF004          # PDU2 → ID 0x0CF00400
            priority: 3
            length: 8
            cycle_ms: 20
            receivers: [cluster]
            signals:
              - {name: engine_speed, encoding: number, byte: 3, byte_length: 2, factor: 0.125, unit: rpm, invalid_raw: 0xFFFF}
      - name: cluster
        address: 0x17
      - name: diag
        address: 0xF9
        frames:
          - name: request
            pgn: 0xEA00          # PDU1: addressed
            destination: 0x00    # → ID 0x18EA00F9
            length: 3
```

#### Transport protocol

A PGN longer than one frame (8 bytes, or 64 on CAN FD) is sent with the J1939-21 transport
protocol: give its full length in `length`, up to 1785 bytes. mapcan reports it as a note
(`j1939-tp`): BAM when it goes to everyone (a PDU2 PGN, or `destination` 0xFF), RTS/CTS when it
goes to one device. The bus load counts its TP.DT packets and TP.CM frames. Generated code packs
and unpacks the whole payload; splitting it into packets is the job of the J1939 stack.

```yaml
- name: soft
  pgn: 0xFEDA            # Software identification
  length: 20                # 3 TP.DT packets + BAM
  trigger: on_request
  signals:
    - {name: software_id, encoding: bytes, charset: ascii, terminator: "*", spn: 234, byte: 0, byte_length: 20}
```

A signal longer than 64 bits can only be bytes (`encoding: bytes`, a byte array or text,
little-endian, starting at a byte boundary).

### Object dictionary

The dictionary of a CANopen device (CiA 301) is written in `objects`: of the bus, the objects every
device of the bus has (the identity 0x1018, the software version 0x100A, a version of the map at
one index for all), of any area; and of the device, its own, in any object area
(0x1000..0xBFFF). A device's object with the index of one of the bus takes its place for that
device. A master reads and writes the objects by SDO; an SDO exchange
(`sdo[]`) and a PDO signal (`index`, `subindex`) address an object of the dictionary but do not
make one.

| Field | Description |
|---|---|
| `index` | Required. 0x1000..0x1FFF communication profile, 0x2000..0x5FFF manufacturer area, 0x6000..0x9FFF standardized device profiles, 0xA000..0xBFFF standardized interface profiles. The data type area (0x0000..0x0FFF) and the reserved one (0xC000..0xFFFF) hold no objects of a device |
| `name` | Required. Identifier (`software_version`) |
| `title`, `description` | Name and description for people |
| `data_type` | A variable (VAR): its CiA 301 type, `unsigned8`..`unsigned64`, `integer8`..`integer64`, `real32`, `real64`, `boolean`, `visible_string`, `octet_string`, `unicode_string`, `time_of_day`, `time_difference`, `domain` |
| `access` | `ro` (the default), `wo`, `rw`, `const` |
| `default` | Value after power-up: a number, text for a string |
| `source` | The value is taken from the map, as a signal's [`source`](#map-version-in-a-frame): `map_version.major`, `.minor`, `.patch` or `layout_crc32`. An unsigned type of at least 8 bits (32 for the CRC) |
| `unit` | Unit of the value |
| `entries` | Instead of `data_type`: the entries of a RECORD by `subindex` from 0x01, each with `subindex`, `name`, `title`, `description`, `data_type`, `access`, `default`, `source`, `unit`. Subindex 0x00 holds the number of entries and is not written |
| `array` | `true`: the entries make an ARRAY, all of one data type |

```yaml
buses:
  - name: drive_bus
    protocol: canopen
    objects:                          # every device of the bus has them
      - index: 0x100A
        name: software_version
        title: Manufacturer software version
        data_type: visible_string
        access: const
      - index: 0x2000
        name: map_version
        title: Map version
        entries:
          - {subindex: 1, name: major, data_type: unsigned8, source: map_version.major}
          - {subindex: 2, name: minor, data_type: unsigned8, source: map_version.minor}
          - {subindex: 3, name: patch, data_type: unsigned8, source: map_version.patch}
          - {subindex: 4, name: layout_crc32, data_type: unsigned32, source: layout_crc32}
    devices:
      - name: drive
        node_id: 0x05
        frames:
          - name: drive_sdo_rx
            canopen: sdo_rx
            sdo:
              - {name: read_sw, command: 0x40, index: 0x100A}
              - {name: read_map_crc, command: 0x40, index: 0x2000, subindex: 4}
```

The web editor has an **Objects** tab in the bus and device settings, next to **Properties**.
Objects are listed by index under a heading per index area. A + on the right of each heading adds
an object; the standard objects of CiA 301 have a checkbox for including them in the dictionary.
On a device's page the bus's objects are locked: they are changed on the bus's page. A click
on an identifier opens the object's form (data type, access, value), a double click renames it. Once a device has a dictionary (its own or
the bus's), an SDO exchange or a PDO signal that addresses an object not in it is noted
(`od-unknown`). See [tests/data/canopen-od.yaml](../tests/data/canopen-od.yaml).

### Reusable structures

The page of a bus or a device has the **Overview** tab and a tab for each of its structures. The left tree lists buses,
devices and frames; signals and flags are opened from the frame layout or its object list.
Use **+ Structure** in the **Structures** list on the overview to add a named enumeration or bit mask.
Use **×** in its row to disable a structure without losing its definitions; adding the same identifier restores it.
Remove all bus locks before disabling a structure containing mandatory entries.

CANopen offers **Objects**, **States** (NMT heartbeat states: boot-up 0, stopped 4, operational 5,
pre-operational 127), and **EEC** (16-bit EMCY emergency error codes). These are selectable templates,
not automatically selected values. User structures such as `warnings`, `fault` and `mode` start empty.
Other bus protocols support user-defined structures without the CANopen templates.
The state and emergency templates follow [CiA error control](https://www.can-cia.org/can-knowledge/error-control-protocols)
and [EMCY](https://www.can-cia.org/can-knowledge/special-function-protocols); generic emergency codes
are also listed in [CANopenNode](https://canopennode.github.io/CANopenNode/group__CO__EM__errorCode__t.html).

Each bus/device has `structures: {name: definition}`. A definition contains:

| Field | Meaning |
|---|---|
| `title` | Optional display title |
| `kind` | `enum` (default) or `bitmask`; mask keys are positive powers of two |
| `enabled` | Defaults to true; false disables the structure locally |
| `values` | Numeric keys mapped to names or `{name, description}`, like `value_tables` |
| `locked` | Bus value keys that devices cannot exclude or override |
| `excluded` | Device exclusions from the bus values; bus locks take precedence |

Bus values are inherited. Devices can add values, override unlocked values, or exclude them.
The bus tab displays a device column for each device and includes device-specific values,
so the same screen shows which device uses each value. Excluded values can be selected again.
Disabling a device structure retains any locked bus values.

Select **Values from structure** in a frame signal/object or flag, or write
`values: 'structure:states'`. Resolution uses the structure of the device that owns the frame,
or the bus for a bus frame. Enumerations become the resolved value table; bit masks become
single-bit flags of the signal, with positions given by the mask keys. The reference remains in
the YAML, so later structure edits propagate to the frame, exports and generated code. A disabled
or missing structure reports an error. Ordinary `values: table_name` references still address
the global `value_tables` dictionary.

Object dictionaries follow the same inclusion policy: a bus object with `locked: true` cannot be
excluded or overridden by a device. A device's `excluded_objects: [0x2000, ...]` removes unlocked
indices. `objects_enabled: false` disables a bus/device dictionary; at the device level locked bus
objects remain. Both bus and device Objects tabs offer every legal object area, not just the
manufacturer area. The bus tab controls locks; device tabs show selection checkboxes and locks.

See [examples/structures.yaml](../examples/structures.yaml) for two devices using common states,
warnings and emergency codes with different selections.

### EDS

A signal of a device's PDO can name the dictionary object it carries: `index` and, for an entry of
a record, `subindex` (0 by default). Signals sharing an `index` with different subindices form a
record. Documents show the object (`OD 0x6041:00`), and `mapcan export eds` writes an EDS file
(CiA 306) per device of a CANopen bus: the mandatory objects (1000, 1001, 1018), the producer
heartbeat time (1017, from a heartbeat frame's `cycle_ms`), the communication and mapping
parameters of each PDO with mapped signals (1400/1600 for RPDOs, 1800/1A00 for TPDOs; COB-ID
`$NODEID+base`, event timer from `cycle_ms`) and the objects themselves. Gaps between mapped
signals are filled with dummy objects. `mapcan import eds` reads such a file, or a vendor's EDS or
DCF, back into a map ([cli.md](cli.md#importing-an-eds-or-dcf)). Objects of the device's
[dictionary](#object-dictionary) are written as described there, with their data type, access and
value, in place of those the file would have otherwise; an object a PDO maps is marked mappable.

```yaml
- name: drive_status
  canopen: pdo_tx1
  length: 6
  cycle_ms: 10
  signals:
    - {name: statusword, encoding: number, index: 0x6041, byte: 0, byte_length: 2}
    - {name: actual_velocity, encoding: number, index: 0x606C, byte: 2, byte_length: 4, representation: twos_complement, unit: rpm}
```

The object's data type is the smallest standard type that holds the signal (`UNSIGNED16`,
`INTEGER32`, `REAL32`, `BOOLEAN` for one bit…). Objects of a TPDO are read-only (`ro`), of an
RPDO writable (`rww`). See [examples/canopen-node.yaml](../examples/canopen-node.yaml).

### SDO (`sdo[]`)

For `sdo_rx`/`sdo_tx` frames you can describe expedited SDO exchanges instead of `signals`:

```yaml
- name: imd_sdo_request
  canopen: sdo_rx
  sdo:
    - name: set_alarm_resistance
      description: Set ALARM_RESISTANCE
      command: 0x2B          # CCS: write 2 bytes
      index: 0x4010
      subindex: 0x01
      value: {name: alarm_resistance, encoding: number, bit_length: 16, unit: kOhm}
```

The value's `encoding` (`number` or `enum`) and `bit_length` (8, 16, 24 or 32) are required.

mapcan builds the frame layout itself: byte 0 is the command, bytes 1–3 the object
(`sdo_object`: the index little-endian in bytes 1–2, the subindex in byte 3, so the raw value is
`index | subindex << 16`), and bytes 4–7 the value, selected by the object (the multiplexer). The
object is an enum of the objects of the device's [dictionary](#object-dictionary) — the bus's and
the device's own, a variable by its name, an entry of an array or a record as `OBJECT_ENTRY` — and
of the objects the exchanges address; an object added to a dictionary appears in the SDO frames of
every device that has it. An `sdo_rx`/`sdo_tx` frame without exchanges and signals is laid out the
same way.

## Sender and receivers

Every frame has exactly one sender, and the map says who it is by where the frame is written:

* **A frame of a device** is sent by that device, and the receiving devices are listed in
  `receivers`. Receivers do not need their own copies of the frame: mapcan derives what each
  device receives.
* **A frame of the bus** (the bus's `frames`) is sent from outside the map: a PC, a tester, a
  third-party controller. List the devices of the map that receive it in `receivers`.
* **A CANopen frame whose ID depends on the receiver's address** (`pdo_rx*`, `sdo_rx`:
  `0x200 + node_id` of the node) is written at the receiving node, which its function makes it
  receive. If the master is in the map, name it in `sender`; otherwise the frame comes from outside
  the map. In general, a frame of a device whose `sender` is another device is received by the
  device.

The direction of a frame for its device (TX or RX, shown in documents and in the editors) follows
from these rules: from the CANopen function (`pdo_tx*`, `sdo_tx`, `emcy`, `heartbeat` are sent,
`pdo_rx*`, `sdo_rx`, `nmt` received), else from `sender`. The field `direction` that set it is
deprecated: `mapcan migrate` removes it, and moves a frame that was an RX frame of a device without a
sender to the frames of its bus, with the device in `receivers`.

```yaml
buses:
  - name: can1
    protocol: can
    frames:
      - name: tester_request    # sent by a diagnostic tester, which is not in the map
        id: 0x7E0
        length: 8
        receivers: [ecu]
    devices:
      - name: ecu
        frames: [...]
```

```yaml
devices:
  - name: master
    node_id: 0x01
    frames:
      - name: master_status
        canopen: pdo_tx1          # sent by master, received by node
        length: 8
        receivers: [node]
  - name: node
    node_id: 0x05
    frames:
      - name: node_command
        canopen: pdo_rx1          # ID 0x205, from the node's node_id
        length: 8
        sender: master         # sent by the master
      - name: node_status
        canopen: pdo_tx1
        length: 8
        receivers: [master]
```

On a J1939 bus the computed ID of an RX frame takes its source address from `sender`, not from
the owner: the owner is the receiver (and, for a PDU1 PGN, may be the `destination`). A frame from
outside the map has no known source address: give its `id` (`frame-id-missing` otherwise).

The owner of an RX frame is always one of its receivers, so it does not need to be listed in
`receivers`. From `sender` and `receivers` across all frames on the bus, mapcan builds:

* in the editor, the **Receives** and **Transmits frames of other devices** cards on each device
  page;
* in documents (PDF, HTML, Markdown), the same tables in each device section, and the sender of
  any frame it differs from the owner;
* in Excel, the "Communication matrix" sheet: frames as rows, devices as columns, TX/RX in the
  cells;
* in DBC, the message transmitter and the signal receivers.

## Named value tables

A value table used by several signals is described once in `value_tables` and referred to by
name. The same works for flags and SDO values:

```yaml
value_tables:
  dc_states: {0: STATE_INIT, 1: STATE_PRECHARGE, 2: STATE_RUN}
...
- {name: dc_state, encoding: enum, byte: 0, byte_length: 1, values: dc_states}
```

An unknown name is an error (`value-table`). The editors show such a signal's values as a
reference; the table itself is edited in `value_tables`.

## Included files

`include` lists files (paths relative to the map file) whose contents are added to the map,
for example the buses and devices shared by several machines:

```yaml
# vehicle.yaml
mapcan: 2
include: [powertrain.yaml]
document: {title: Vehicle, language: en}
buses:
  - name: can1
    protocol: canopen
    devices: [...]
```

```yaml
# powertrain.yaml
# yaml-language-server: $schema=https://ordu1453.github.io/mapcan/schema/part-v2.json
mapcan: 2
part_of: vehicle.yaml   # the map that includes this file
value_tables: {...}
buses:
  - name: can1          # already described: devices and frames are added to it
    devices: [...]
  - name: can2          # new bus
    protocol: j1939
    devices: [...]
```

See [examples/tractor/](../examples/tractor/tractor.yaml) for a complete map in two files.

An included file starts with `mapcan: 2` (the same format version as the map) and `part_of`:
the path of the map that includes it, relative to the included file. A file that names another
map, or another format version, is an error (`include`); a file without these two keys still
loads, with the warning `include-part-of`. On the command line such a file is reported as a part
of its map: validate the map instead. In VS Code it is checked as a part of the map named in
`part_of` (with the unsaved text of both files): its messages show in it, the Map view shows the
whole map, and Go to Definition leads to devices of the main file. Its nodes are edited as text for
now; the forms show them read-only. Its schema is
[`schema/mapcan-part.schema.json`](../schema/mapcan-part.schema.json)
(`mapcan schema --part`), published at `https://ordu1453.github.io/mapcan/schema/part-v2.json`.

Besides them an included file may contain only `buses` and `value_tables`. A bus that the main
file (or an earlier included file) already describes can only get more `devices` and `frames`;
its other fields, and a value table name used twice, are errors (`include`). Included files are
not nested.

To keep one file per device, add a device with **Add Device in a New File…** on a bus in the
VS Code Map view, or **+ Device in a new file** on a bus page of the web editor: the editor makes
the file (by default `devices/<name>.yaml`) with the device, named after the file when that name
is a free identifier on the bus, and adds it to `include`, in one edit. Deleting a device from the
editors' trees deletes an included file it leaves adding nothing to the map (only the bus by name,
without devices, frames or value tables), with its line of `include`; Undo brings both back.

Validation, documents and generated code use the whole map. Messages about an included file
point into that file on the command line; in the editors they are shown on the `include` line
of the main file, with the file and line in the text. The editors' trees show the included buses,
devices and frames in their places, marked with the file name; their forms are read-only (the
editors change the main file only), and clicking such a node in VS Code opens it in its file.
Included devices can be chosen as senders and receivers of the main file's frames.

## Paths of signals

A frame, signal or flag is referred to from outside the map (dashboard layouts, plots, alarm
thresholds, columns of decoded logs) by its **canonical path**, its names joined with dots:

| Node | Path | Example |
|---|---|---|
| Frame | `bus.frame` | `powertrain.eec1` |
| Signal | `bus.frame.signal` | `powertrain.eec1.engine_speed` |
| Field of a bit field | `bus.frame.signal.flag` | `can1.bms_faults.faults.overvoltage` |

The path is unique: bus names are unique in the map (`duplicate-bus-name`), frame names on their bus
wherever the frame is described (`duplicate-frame-name`), and signal and flag names in their frame
(`duplicate-signal-name`). The device that describes a frame is not part of the path, so moving a frame
from one device to another, or from a device to the bus, keeps it. Names are identifiers, so a path has
no other dots. The signals of an SDO exchange have no path.

Renaming a bus, frame, signal or flag changes the path. `mapcan diff` reports a frame, signal or flag
that keeps its place under a new name as **renamed**, with the old and the new path (`old` and `new`
in `--format json`), so that the references can be updated: a frame with the same ID, length and places
of its signals, a signal with the same bits, byte order and encoding, a flag with the same bits. Only
one candidate on each side counts; otherwise the change is a removal and an addition. In the editors,
**Copy Path** (the tree's context menu in VS Code, the button next to the node's name in the web editor)
copies the path of the selected node.

## Versioning and compatibility

`mapcan: 2` is the version of the format, not of the program. What it promises:

- **Additions keep the version.** New optional fields, new values of an enumeration and new rules
  keep `mapcan: 2`. Every map that was valid stays valid; a map that uses a new field needs a mapcan
  that knows it (see [the format changelog](format-changelog.md)).
- **Renames keep the version too.** When a field gets a clearer name (or several fields become one, or
  fields move into a nested block),
  the former spelling stays accepted for the whole of the version. It is read as the current one with
  the warning `deprecated-key`; messages about the field still point at what is written. The
  editors show and write the current name: editing such a field renames it in place, keeping its
  position and comment. A map that has both names is an error.
- **`mapcan migrate FILE…`** rewrites the former names in the map and its included files, keeping
  comments and layout; `mapcan migrate --check` exits 1 if anything is left (for CI). In VS Code the
  quick fix of `deprecated-key` does the same.
- **Removing a field or a value, or changing its meaning, needs a new version**, read side by side with
  the previous one and converted by `mapcan migrate`. Version 2 removed the signal encodings `raw`,
  `scaled`, `float`, `flag` and `string` (see the table below).
- **Version 1 is still read.** A map with `mapcan: 1` (and its included files, also `mapcan: 1`) loads
  as version 2 would read it, with the note `format-v1`: its encodings are converted as the table below
  shows, and generated code, DBC and documents are those of the converted map. `mapcan migrate`
  rewrites the files in version 2 (also the `$schema` line, to `v2.json`); in VS Code the quick fix of
  `format-v1` rewrites the file open. Version 2 does not read the encodings of version 1.
- **Rule codes do not change**, so `lint.disable` and `--disable` keep working: `dlc-range`, for
  example, keeps its code after `dlc` became `length`.

| Former name | Current name | Since |
|---|---|---|
| bus `interface` | `connector` | 0.21 |
| `document` `logo`, `designation`, `litera`, `city`, `signatures`, `approve`, `agree` | the same keys in `document.print` | 0.21 |
| frame `dlc` | `length` | 0.21 |
| signal `signed` + `signed_code` | `representation` | 0.21 |
| SDO value `signed` | `representation` | 0.21 |
| frame `type` (`raw`: omitted) | `canopen` | 0.21 |
| signal `invalid` | `invalid_raw` | 0.21 |

Version 1 → version 2 (mapcan 0.24, #140):

| Version 1 | Version 2 |
|---|---|
| `encoding: raw`, `encoding: scaled` (signal or SDO value) | `encoding: number` |
| `encoding: float` | `encoding: number` + `representation: float` |
| `encoding: flag` | `encoding: enum` + `bit_length: 1` when no length is written |
| `encoding: string` | `encoding: bytes` + `charset: ascii` when no `charset` is written |

An `enum` of version 1 with `representation` (signed values) or `invalid_raw` has no equivalent in version 2: it
is read as an `enum` and reported (`encoding-field`), to be rewritten by hand (a `number`, or the "no data"
values moved into the value table).

## Canonical layout

The same map can be written with the keys in any order. `mapcan fmt FILE…` writes the keys of every
node in one order, so that diffs of maps edited by different people and editors show only what changed;
`mapcan fmt --check` exits 1 if a file is not in that order (for CI and a pre-commit hook). Included
files are formatted with their map. `--check` also notes signal positions written in another notation
than the editors write (see [Shorthand position](#shorthand-position)); they do not fail the check.

Only the order changes. Comments move with their key (a comment line just above a key belongs to it),
and the author's choices stay: block or flow style (`{name: …}`), the position notation (`start_bit`
or `byte`), hexadecimal or decimal numbers, blank lines. A flow mapping written over several lines is
wrapped at the width it had. Keys the format does not know stay after the known ones, and value tables
keep their order.

| Node | Order |
|---|---|
| Map | `mapcan`, `part_of`, `document`, `include`, `lint`, `value_tables`, `buses` |
| `document` | `title`, `subtitle`, `version`, `date`, `author`, `organization`, `language`, `bit_numbering`, `print`, `history` |
| Bus | `name`, `title`, `description`, `protocol`, `connector`, `bitrate`, `sample_point`, `fd`, `data_bitrate`, `data_sample_point`, `brs`, `frames`, `objects_enabled`, `objects`, `structures`, `devices` |
| Device | `name`, `short`, `title`, `description`, `node_id`, `address`, `objects_enabled`, `objects`, `excluded_objects`, `structures`, `frames` |
| Dictionary object | `index`, `name`, `title`, `description`, `data_type`, `access`, `default`, `source`, `unit`, `array`, `entries` |
| Entry of an object | `subindex`, `name`, `title`, `description`, `data_type`, `access`, `default`, `source`, `unit` |
| Frame | `name`, `title`, `description`, `comment`, `canopen`, `id`, `extended`, `pgn`, `priority`, `destination`, `length`, `brs`, `direction`, `cycle_ms`, `trigger`, `inhibit_ms`, `timeout_ms`, `sender`, `receivers`, `signals`, `sdo` |
| Signal | `name`, `title`, `description`, `comment`, `encoding`, `start_bit`, `byte`, `bit`, `bit_length`, `byte_length`, `byte_order`, `representation`, `charset`, `terminator`, `factor`, `offset`, `unit`, `min`, `max`, `values`, `value_format`, `flags`, `multiplexer`, `mux`, `initial`, `source`, `invalid_raw`, `spn`, `index`, `subindex` |
| Flag | `name`, `bit`, `bit_length`, `description`, `values`, `multiplexer` |
| SDO exchange | `name`, `description`, `command`, `index`, `subindex`, `value` |

The examples of the repository are kept in this layout.

## Validation rules

`mapcan rules` prints the full list. Severities: **error** (generation stops, exit code 1),
**warning** (exit code 1 only with `--strict`), **info** (shown with `--info`). Any rule can be
turned off with `--disable CODE` or `lint.disable`.

### Syntax and structure

| Code | Severity | What is checked |
|---|---|---|
| `yaml` | error | YAML syntax error, duplicate key |
| `schema` | error | Schema violation: wrong type, missing required field or invalid value |
| `number-comma` | error | Number written with a decimal comma (0,1 instead of 0.1) |
| `number-cyrillic-x` | error | Cyrillic “х” in a hexadecimal number |
| `number-quoted` | warning | Number written as a quoted string |
| `format-v1` | info | A map of format version 1: still read, `mapcan migrate` rewrites it in version 2. See [Versioning and compatibility](#versioning-and-compatibility) |
| `deprecated-key` | warning | A field under its former name: still read, `mapcan migrate` rewrites it (an error when the current name is set too). See [Versioning and compatibility](#versioning-and-compatibility) |
| `include` | error | Included file not found, it has keys that cannot be included, or it names another map (`part_of`) or format version |
| `include-part-of` | warning | Included file does not start with `mapcan` and `part_of` |
| `value-table` | error | `values` names a table that is not in `value_tables` |

### Names

| Code | Severity | What is checked |
|---|---|---|
| `invalid-identifier` | error | Name cannot be used as a C/Python identifier |
| `reserved-identifier` | error | Name is a C/Python keyword or a member of the generated class |
| `name-collision` | error | Names collide in generated code (differ only in case, or clash with a _phys property) |
| `name-style` | warning | Name does not match the style rule (lint) |
| `name-inconsistent` | warning | The same value name is spelled differently |
| `duplicate-bus-name` | error | Duplicate bus name in the map |
| `duplicate-device-name` | error | Duplicate device name on the bus |
| `duplicate-frame-name` | error | Duplicate frame name on the bus |
| `duplicate-signal-name` | error | Duplicate signal/flag name in the frame |
| `duplicate-enum-name` | warning | Same name for different enum values |
| `duplicate-short` | warning | Duplicate device short label on the bus |

### Bus and addressing

| Code | Severity | What is checked |
|---|---|---|
| `bitrate-nonstandard` | warning | Non-standard bit rate (125000, 250000, 500000, 1000000…), or data phase bit rate (1000000, 2000000, 5000000, 8000000…) |
| `bus-load` | warning | Estimated bus load above 70%: cyclic frames at their period, frames sent on an event at their minimum interval (`inhibit_ms`, the worst case); event frames without one are not counted. On CAN FD the data phase of frames with BRS is counted at `data_bitrate`; without it, the load of such a bus is not estimated |
| `brs-without-fd` | warning | brs is set on a bus that is not CAN FD and is not used |
| `data-bitrate-without-fd` | warning | `data_bitrate` or `data_sample_point` on a bus that is not CAN FD |
| `data-bitrate-range` | error | `data_bitrate` is lower than `bitrate` |
| `duplicate-node-id` | error | Duplicate node_id on the bus |
| `node-id-range` | error | CANopen node_id outside 1..127 |
| `frame-id-missing` | error | Cannot determine the frame's CAN ID |
| `duplicate-can-id` | error | Duplicate CAN ID on the bus |
| `can-id-range` | error | CAN ID does not fit in 11 bits (needs extended: true) |
| `dlc-range` | error | Frame length that no DLC can encode: above 8 on a classic CAN bus, not 0..8, 12, 16, 20, 24, 32, 48, 64 on CAN FD |
| `dlc-missing` | error | Frame has no `length` (only CANopen service frames may omit it) |
| `canopen-dlc` | warning | Length of a CANopen service frame does not match CiA 301 |
| `frame-type-protocol` | warning | `canopen` set on a frame of a non-CANopen bus |
| `byte-order-protocol` | warning | A big-endian signal spanning bytes on a CANopen or J1939 bus: both carry little-endian data (CiA 301, SAE J1939-71) |
| `direction-deprecated` | warning | `direction` is set: it follows from the CANopen function and `sender`; a frame from outside the map goes to the frames of its bus. `mapcan migrate` does both |
| `direction-mismatch` | warning | Direction conflicts with the frame's CANopen function |

### SAE J1939

| Code | Severity | What is checked |
|---|---|---|
| `j1939-address` | error | J1939 address outside 0..253 or repeated on the bus |
| `j1939-pdu1-pgn` | warning | PDU1 PGN (PF < 240) with a non-zero low byte |
| `j1939-destination` | warning | destination set for a PDU2 PGN (PF ≥ 240) and unused |
| `j1939-field-protocol` | warning | pgn/priority/destination/address/spn on a non-J1939 bus |
| `j1939-spn-duplicate` | warning | The same SPN on several signals of the bus |
| `j1939-tp` | info | A PGN longer than 8 bytes is sent with the J1939-21 transport protocol |
| `canopen-od` | warning | Dictionary object on a signal outside a device's PDO, or outside 0x2000..0xBFFF |
| `od-duplicate` | warning | The same dictionary object on several signals of a device |
| `od-subindex-zero` | error | A signal at subindex 0 of an array or a record: subindex 0 holds the number of its entries |
| `od-protocol` | warning | `objects` on a bus that is not CANopen |
| `od-object-area` | error | A dictionary object in the data type area (0x0000..0x0FFF) or the reserved one (0xC000..0xFFFF) |
| `od-object-duplicate` | error | The same index or name twice in a dictionary, or the same subindex or name twice in an object |
| `od-object-shape` | error | An object with both `data_type` and `entries` or with neither, `default`/`source`/`unit` of an array or a record on the object instead of its entries, an array of several data types |
| `od-default` | error | `default` that does not fit the data type, `default` with `source`, `source` of a type too short for it |
| `od-unknown` | info | An SDO exchange or a PDO signal addresses an object that is not in the device's dictionary |

### Sender and receivers

| Code | Severity | What is checked |
|---|---|---|
| `unknown-receiver` | error | Frame receiver is not defined on the bus |
| `unknown-sender` | error | Frame sender is not defined on the bus |
| `sender-mismatch` | warning | sender conflicts with the frame direction or matches a receiver |
| `rx-duplicate` | error | RX frame duplicates another device's frame (describe the frame at its sender) |
| `rx-no-sender` | info | RX frame without a sender |
| `no-receivers` | info | Frame has no receivers on the bus |

### Transmission

| Code | Severity | What is checked |
|---|---|---|
| `timeout-short` | warning | `timeout_ms` is not longer than `cycle_ms`: the frame would time out between two transmissions |
| `cycle-unexpected` | error | `cycle_ms` set together with `trigger: on_request` |
| `inhibit-long` | warning | `inhibit_ms` is longer than `cycle_ms`: the frame cannot be sent every period |
| `inhibit-cyclic` | info | `inhibit_ms` on a frame sent only cyclically changes nothing |

### Signal layout

| Code | Severity | What is checked |
|---|---|---|
| `signal-out-of-frame` | error | Signal extends beyond the frame length |
| `bit-overlap` | error | Overlapping signals (multiplexing-aware) |
| `float-length` | error | A floating-point signal must be 32 or 64 bits |
| `signal-length` | error | A signal longer than 64 bits that is not aligned bytes |
| `string-field` | error | Text (`bytes` with `charset`) that does not start at a byte boundary or take whole bytes, or a `terminator` that is not one byte |

### Values and conversion

| Code | Severity | What is checked |
|---|---|---|
| `enum-overflow` | error | Enum value does not fit in the field width |
| `zero-factor` | error | Zero factor |
| `range-overflow` | warning | min/max outside the range the field can represent |
| `min-max` | error | min is greater than max |
| `initial-range` | warning | Default value outside the signal's range |
| `source-value` | error | A `source` value that cannot be sent: the map version is not numeric, the value does not fit in the signal, or `initial` is set too |
| `invalid-overflow` | error | A value or range of `invalid_raw` does not fit in the signal width |
| `invalid-in-range` | warning | A value or range of `invalid_raw` maps into the `min..max` range: a receiver cannot tell it from a real value |
| `signed-code` | info | `ones_complement` or `sign_magnitude`: DBC stores two's complement only |
| `missing-unit` | info | Physical quantity without a unit |

### Bit fields

| Code | Severity | What is checked |
|---|---|---|
| `encoding-field` | error | A field is set that does not apply to the signal's encoding (see [Encodings](#encodings)) |
| `flag-out-of-field` | error | Flag extends beyond the bit field |
| `flag-overlap` | error | Flags overlap inside the bit field |

### Multiplexing

| Code | Severity | What is checked |
|---|---|---|
| `mux-no-selector` | error | Multiplexed signal in a frame without a selector |
| `mux-multiple-selectors` | error | More than one selector in the frame |
| `mux-value-overflow` | error | mux value does not fit in the selector |
| `mux-value-unknown` | warning | mux value is not in the selector's value table |
| `mux-selector-muxed` | error | Selector is itself multiplexed |

### SDO

| Code | Severity | What is checked |
|---|---|---|
| `sdo-frame-type` | warning | sdo description on a frame that is not sdo_tx/sdo_rx |
| `sdo-duplicate` | error | Duplicate SDO exchange (command, index, subindex) |

### Document

| Code | Severity | What is checked |
|---|---|---|
| `logo-missing` | warning | Logo file not found |
| `logo-format` | error | Unsupported logo format |
| `history-version` | warning | Document version (or date) written in `document` differs from the latest revision history entry |
| `version-redundant` | warning | `document.version` or `document.date` repeats the latest revision history entry: remove it (`mapcan migrate`, quick fix in VS Code) |
| `version-format` | warning | Map version is not `MAJOR.MINOR` or `MAJOR.MINOR.PATCH` |
| `missing-description` | info | Signal has no description |
| `missing-title` | info | Bus or device has no full name (`title`) |
| `empty-frame` | info | Frame has no signals |
