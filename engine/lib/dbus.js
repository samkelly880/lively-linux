// SPDX-License-Identifier: MIT

export const ENGINE_IFACE_XML = `
<node>
  <interface name="org.livelylinux.Engine">
    <method name="Apply">
      <arg type="s" name="id" direction="in"/>
    </method>
    <method name="Stop"/>
    <method name="Status">
      <arg type="s" name="json" direction="out"/>
    </method>
    <method name="SetPointer">
      <arg type="i" name="monitor" direction="in"/>
      <arg type="d" name="x" direction="in"/>
      <arg type="d" name="y" direction="in"/>
    </method>
    <method name="SyncLayout"/>
    <signal name="ApplyStarted">
      <arg type="u" name="generation"/>
      <arg type="i" name="monitorCount"/>
    </signal>
  </interface>
</node>
`;

export const SHELL_IFACE_XML = `
<node>
  <interface name="org.livelylinux.Shell">
    <method name="Ping">
      <arg type="s" name="major" direction="out"/>
    </method>
    <method name="EnsureRenderer"/>
    <signal name="CloneAck">
      <arg type="u" name="generation"/>
      <arg type="i" name="cloneCount"/>
    </signal>
  </interface>
</node>
`;
