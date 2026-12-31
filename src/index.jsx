import React from "react";
import { definePlugin } from "@netcatty/plugin-sdk";
import { registerHostReactView } from "@netcatty/plugin-sdk/host-react";
import css from "./styles.css";
import { ExplorerApp } from "./ExplorerApp.jsx";

const VIEW_ID = "com.netcatty.resource-explorer.sidebar";

export default definePlugin({
  activate(context) {
    context.subscriptions.add(
      registerHostReactView(
        context.views,
        VIEW_ID,
        () => <ExplorerApp context={context} />,
        css,
      ),
    );
  },
});
