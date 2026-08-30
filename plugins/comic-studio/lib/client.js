window.__ModuleLoader__.load({
  id: "dsh-comic-studio",
  factory: (require) => {
var module = { exports: {} };
var exports = module.exports;
    "use strict";
    var __create = Object.create;
    var __defProp = Object.defineProperty;
    var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
    var __getOwnPropNames = Object.getOwnPropertyNames;
    var __getProtoOf = Object.getPrototypeOf;
    var __hasOwnProp = Object.prototype.hasOwnProperty;
    var __export = (target, all) => {
      for (var name2 in all)
        __defProp(target, name2, { get: all[name2], enumerable: true });
    };
    var __copyProps = (to, from, except, desc) => {
      if (from && typeof from === "object" || typeof from === "function") {
        for (let key of __getOwnPropNames(from))
          if (!__hasOwnProp.call(to, key) && key !== except)
            __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
      }
      return to;
    };
    var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
      // If the importer is in node compatibility mode or this is not an ESM
      // file that has been converted to a CommonJS file using a Babel-
      // compatible transform (i.e. "__esModule" has not been set), then set
      // "default" to the CommonJS "module.exports" for node compatibility.
      isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
      mod
    ));
    var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);

    // src/client/index.tsx
    var index_exports = {};
    __export(index_exports, {
      apply: () => apply,
      inject: () => inject,
      name: () => name
    });
    module.exports = __toCommonJS(index_exports);
    var React14 = __toESM(require("react"), 1);

    // src/client/StudioView.tsx
    var React13 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives11 = require("@deepseek-ai/dsh-client-ui-primitives");

    // src/client/ProjectRail.tsx
    var React3 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives3 = require("@deepseek-ai/dsh-client-ui-primitives");

    // src/client/Loading.tsx
    var React = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
    var import_jsx_runtime = require("react/jsx-runtime");
    function Spinner({ size = 16 }) {
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_dsh_client_ui_primitives.IconLoadingOutline16, { size, className: "cs-spin" });
    }
    function Skeleton({ shape, rows = 3, label = "\u52A0\u8F7D\u4E2D" }) {
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)("div", { className: "cs-skel", "data-shape": shape, role: "status", "aria-busy": "true", "aria-label": label, children: Array.from({ length: rows }, (_, i) => /* @__PURE__ */ (0, import_jsx_runtime.jsx)("i", {}, i)) });
    }
    function Img({ src, alt, className, fallback, lazy, onError }) {
      const [state, setState] = React.useState("loading");
      const ref = React.useRef(null);
      React.useEffect(() => {
        setState("loading");
      }, [src]);
      React.useEffect(() => {
        const el = ref.current;
        if (el === null) return;
        if (el.complete) setState(el.naturalWidth > 0 ? "ready" : "error");
      }, [src]);
      if (state === "error" && fallback !== void 0) return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(import_jsx_runtime.Fragment, { children: fallback });
      return /* @__PURE__ */ (0, import_jsx_runtime.jsx)(
        "img",
        {
          ref,
          src,
          alt,
          className,
          loading: lazy === true ? "lazy" : void 0,
          "data-load": state,
          onLoad: () => setState("ready"),
          onError: () => {
            setState("error");
            onError?.();
          }
        }
      );
    }
    function LoadError({ what, onRetry, retrying = false, className }) {
      return /* @__PURE__ */ (0, import_jsx_runtime.jsxs)("div", { className: className ?? "cs-rail-empty", "data-tone": "err", role: "alert", children: [
        what,
        "\u52A0\u8F7D\u5931\u8D25",
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("br", {}),
        /* @__PURE__ */ (0, import_jsx_runtime.jsx)("button", { type: "button", className: "cs-rail-retry", disabled: retrying, onClick: onRetry, children: retrying ? /* @__PURE__ */ (0, import_jsx_runtime.jsxs)(import_jsx_runtime.Fragment, { children: [
          /* @__PURE__ */ (0, import_jsx_runtime.jsx)(Spinner, { size: 12 }),
          " \u91CD\u8BD5\u4E2D"
        ] }) : "\u91CD\u8BD5" })
      ] });
    }

    // src/client/ModePicker.tsx
    var React2 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives2 = require("@deepseek-ai/dsh-client-ui-primitives");
    var import_jsx_runtime2 = require("react/jsx-runtime");
    var CANVAS_READY = true;
    var OPTIONS = [
      {
        mode: "studio",
        title: "\u77ED\u5267\u5DE5\u573A",
        tagline: "\u586B\u51E0\u4E2A\u6846\uFF0C\u4E00\u952E\u6210\u7247",
        engine: "\u706B\u5C71\u65B9\u821F \xB7 Seedream + Seedance",
        bullets: [
          "\u4E00\u53E5\u8BDD\u7ACB\u9879\uFF0C\u81EA\u52A8\u5B9A\u5267\u540D\u3001\u4E3B\u7EBF\u4E0E\u89D2\u8272\u73ED\u5E95",
          "\u5B9A\u5986\u56FE\u5168\u5267\u5171\u7528\uFF0C\u8DE8\u96C6\u4EBA\u7269\u957F\u5F97\u4E00\u6837",
          "\u6574\u96C6\u4E00\u6B21\u8DD1\u5B8C\uFF0C\u5931\u8D25\u80FD\u4ECE\u65AD\u70B9\u7EED\u8DD1"
        ],
        ready: true
      },
      {
        mode: "canvas",
        title: "\u753B\u5E03",
        tagline: "\u6BCF\u4E00\u955C\u644A\u5F00\uFF0C\u6328\u4E2A\u8C03",
        engine: "ComfyUI \xB7 \u7ECF RunningHub",
        bullets: [
          "\u5267\u96C6 / \u5206\u955C / \u89C6\u9891\u6BB5 \u6446\u6210\u4E00\u5F20\u56FE\uFF0C\u5361\u5728\u54EA\u4E00\u6B65\u4E00\u773C\u770B\u89C1",
          "\u5355\u4E2A\u5206\u955C\u80FD\u91CD\u8DD1\u3001\u80FD\u6362\u53C2\u8003\u56FE\u3001\u80FD\u53EA\u6539\u4E00\u955C",
          "\u5E95\u6A21\u4E0E\u753B\u98CE\u53EF\u6362\uFF08LoRA / ControlNet / \u8EAB\u4EFD\u6CE8\u5165\uFF09"
        ],
        ready: CANVAS_READY,
        partial: "\u51FA\u56FE\u5F85\u63A5"
      }
    ];
    function ModePicker({ onPick, onCancel }) {
      const [sel, setSel] = React2.useState(
        OPTIONS.find((o) => o.ready)?.mode ?? "studio"
      );
      const picked = OPTIONS.find((o) => o.mode === sel);
      return /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
        import_dsh_client_ui_primitives2.Modal,
        {
          open: true,
          onClose: onCancel,
          title: "\u65B0\u5EFA\u4E00\u90E8\u5267",
          closeLabel: "\u5173\u95ED",
          description: "\u9009\u4E00\u6761\u751F\u4EA7\u7EBF\u3002\u5EFA\u5B8C\u4E4B\u540E\u4E0D\u80FD\u6539\u2014\u2014\u4E24\u6761\u7EBF\u7684\u89D2\u8272\u5B9A\u5986\u56FE\u4E92\u76F8\u5582\u4E0D\u8FDB\u53BB\u3002",
          footer: /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(import_jsx_runtime2.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(import_dsh_client_ui_primitives2.Button, { variant: "ghost", onClick: onCancel, children: "\u53D6\u6D88" }),
            /* @__PURE__ */ (0, import_jsx_runtime2.jsx)(
              import_dsh_client_ui_primitives2.Button,
              {
                variant: "primary",
                disabled: !picked?.ready,
                onClick: () => {
                  if (picked?.ready) onPick(sel);
                },
                children: picked?.ready ? `\u7528\u300C${picked.title}\u300D\u5EFA` : "\u8FD9\u6761\u7EBF\u8FD8\u6CA1\u597D"
              }
            )
          ] }),
          children: /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "cs-modepick", role: "radiogroup", "aria-label": "\u751F\u4EA7\u7EBF", children: OPTIONS.map((o) => /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)(
            "button",
            {
              type: "button",
              className: "cs-modecard",
              role: "radio",
              "aria-checked": sel === o.mode,
              "data-sel": sel === o.mode,
              "data-off": !o.ready,
              disabled: !o.ready,
              onClick: () => setSel(o.mode),
              onDoubleClick: () => {
                if (o.ready) onPick(o.mode);
              },
              children: [
                /* @__PURE__ */ (0, import_jsx_runtime2.jsxs)("div", { className: "cs-modecard-head", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "cs-modecard-title", children: o.title }),
                  !o.ready ? /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "cs-modecard-soon", children: "\u7B79\u5907\u4E2D" }) : o.partial && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("span", { className: "cs-modecard-soon", children: o.partial })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "cs-modecard-tag", children: o.tagline }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("ul", { className: "cs-modecard-list", children: o.bullets.map((b) => /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("li", { children: b }, b)) }),
                /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "cs-modecard-engine", children: o.ready ? o.engine : o.notReady }),
                o.ready && o.partial && /* @__PURE__ */ (0, import_jsx_runtime2.jsx)("div", { className: "cs-modecard-warn", children: "\u73B0\u5728\u80FD\u7ACB\u9879\u3001\u751F\u6210\u5267\u672C\u3001\u628A\u6BCF\u4E00\u955C\u6446\u51FA\u6765\u770B\uFF1B\u51FA\u56FE\u4E0E\u51FA\u89C6\u9891\u8FD8\u6CA1\u63A5\u4E0A ComfyUI\u3002" })
              ]
            },
            o.mode
          )) })
        }
      );
    }

    // src/client/ProjectRail.tsx
    var import_jsx_runtime3 = require("react/jsx-runtime");
    function ProjectRail({
      api,
      projects,
      projectsState,
      addBusy,
      refresh,
      retry,
      projectId,
      episodeId,
      onOpenProject,
      onOpenEpisode,
      onAddEpisode,
      onProjectDeleted,
      requestRemoveEpisode,
      ask,
      notify,
      busy
    }) {
      const [overrides, setOverrides] = React3.useState({});
      const [menuFor, setMenuFor] = React3.useState(null);
      const [renaming, setRenaming] = React3.useState(null);
      const [creating, setCreating] = React3.useState(false);
      const [picking, setPicking] = React3.useState(false);
      const [busyProject, setBusyProject] = React3.useState(null);
      const isOpen = (id) => overrides[id] ?? id === projectId;
      const toggle = (id) => setOverrides((o) => ({ ...o, [id]: !isOpen(id) }));
      const createProject = async (mode) => {
        if (creating) return;
        setPicking(false);
        setCreating(true);
        try {
          const created = await api.projectCreate({ title: "\u65B0\u9879\u76EE", mode });
          await refresh();
          setOverrides((o) => ({ ...o, [created.id]: true }));
          onOpenProject(created.id);
          setRenaming(created.id);
        } catch (e) {
          notify("\u65B0\u5EFA\u9879\u76EE\u5931\u8D25\uFF1A" + String(e), true);
        } finally {
          setCreating(false);
        }
      };
      const onMenu = (project, id) => {
        setMenuFor(null);
        if (id === "rename") {
          setRenaming(project.id);
          return;
        }
        if (id === "series") {
          onOpenProject(project.id);
          return;
        }
        if (id === "episode") {
          setOverrides((o) => ({ ...o, [project.id]: true }));
          void onAddEpisode(project.id);
          return;
        }
        if (id === "duplicate") {
          void (async () => {
            setBusyProject(project.id);
            try {
              await api.projectDuplicate({ id: project.id });
              await refresh();
              notify("\u5DF2\u590D\u5236\u6574\u90E8\u5267");
            } catch (e) {
              notify("\u590D\u5236\u5931\u8D25\uFF1A" + String(e), true);
            } finally {
              setBusyProject(null);
            }
          })();
          return;
        }
        if (id === "delete") {
          ask({
            title: `\u5220\u9664\u300C${project.title}\u300D\uFF1F`,
            description: "\u8FD9\u90E8\u5267\u7684\u5168\u90E8\u5267\u96C6\u3001\u73ED\u5E95\u3001\u5206\u955C\u4E0E\u5DF2\u751F\u6210\u7684\u7D20\u6750\u8BB0\u5F55\u90FD\u4F1A\u4E00\u5E76\u5220\u9664\uFF0C\u4E14\u65E0\u6CD5\u6062\u590D\u3002",
            confirmLabel: "\u5220\u9664\u6574\u90E8\u5267",
            danger: true,
            onConfirm: async () => {
              try {
                await api.projectDelete({ id: project.id });
                await refresh();
                if (project.id === projectId) onProjectDeleted(project.id);
                notify("\u5DF2\u5220\u9664");
              } catch (e) {
                notify("\u5220\u9664\u5931\u8D25\uFF1A" + String(e), true);
              }
            }
          });
        }
      };
      return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("aside", { className: "cs-rail", children: [
        picking && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(ModePicker, { onPick: (m) => {
          void createProject(m);
        }, onCancel: () => setPicking(false) }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "cs-rail-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cs-rail-title", children: "\u5267\u76EE" }),
          /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_dsh_client_ui_primitives3.Tooltip, { label: "\u65B0\u5EFA\u4E00\u90E8\u5267", side: "bottom", children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
            "button",
            {
              type: "button",
              className: "cs-iconbtn",
              disabled: creating,
              onClick: () => setPicking(true),
              "aria-label": "\u65B0\u5EFA\u4E00\u90E8\u5267",
              children: creating ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Spinner, { size: 16 }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_dsh_client_ui_primitives3.IconProjectAddOutline16, { size: 16 })
            }
          ) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "cs-rail-list", "aria-busy": projectsState === "loading", children: [
          projectsState === "loading" && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Skeleton, { shape: "rail", rows: 4, label: "\u6B63\u5728\u52A0\u8F7D\u5267\u76EE" }),
          projectsState === "error" && projects.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(LoadError, { what: "\u5267\u76EE\u5217\u8868", onRetry: retry }),
          projectsState === "ready" && projects.length === 0 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "cs-rail-empty", children: [
            "\u8FD8\u6CA1\u6709\u5267\u76EE",
            /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("br", {}),
            "\u70B9\u53F3\u4E0A\u89D2 \uFF0B \u5EFA\u4E00\u90E8"
          ] }),
          projectsState !== "loading" && projects.map((project) => {
            const eps = project.episodes ?? [];
            const open2 = isOpen(project.id);
            const activeSeries = project.id === projectId && episodeId === null;
            return /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "cs-proj", children: [
              /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
                "div",
                {
                  className: "cs-proj-row",
                  "data-active": activeSeries,
                  "data-within": project.id === projectId && episodeId !== null,
                  onClick: () => {
                    if (renaming !== project.id) onOpenProject(project.id);
                  },
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "cs-twisty",
                        "data-open": open2,
                        "aria-label": open2 ? "\u6298\u53E0" : "\u5C55\u5F00",
                        onClick: (e) => {
                          e.stopPropagation();
                          toggle(project.id);
                        },
                        children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_dsh_client_ui_primitives3.IconTriangleRightFill14, { size: 12 })
                      }
                    ),
                    renaming === project.id ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                      RenameField,
                      {
                        initial: project.title,
                        onCancel: () => setRenaming(null),
                        onCommit: async (title) => {
                          setRenaming(null);
                          if (title === project.title) return;
                          setBusyProject(project.id);
                          try {
                            await api.projectRename({ id: project.id, title });
                            await refresh();
                          } catch (e) {
                            notify("\u6539\u540D\u5931\u8D25\uFF1A" + String(e), true);
                          } finally {
                            setBusyProject(null);
                          }
                        }
                      }
                    ) : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, { children: [
                      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cs-proj-name", title: project.title, children: project.title }),
                      project.mode === "canvas" && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cs-proj-mode", title: "\u753B\u5E03\u6A21\u5F0F \xB7 ComfyUI", children: "\u753B\u5E03" }),
                      busyProject === project.id ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Spinner, { size: 12 }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("span", { className: "cs-proj-count", children: [
                        eps.length,
                        "\u96C6"
                      ] }),
                      /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                        import_dsh_client_ui_primitives3.Menu,
                        {
                          open: menuFor === project.id,
                          portal: true,
                          align: "end",
                          onClose: () => setMenuFor(null),
                          onSelect: (id) => onMenu(project, id),
                          items: [
                            { id: "series", label: "\u5267\u8BBE\u5B9A" },
                            { id: "rename", label: "\u91CD\u547D\u540D" },
                            { id: "episode", label: "\u65B0\u589E\u4E00\u96C6", disabled: busy || addBusy },
                            { id: "duplicate", label: "\u590D\u5236\u6574\u90E8\u5267", disabled: busyProject !== null },
                            { type: "separator", id: "s1" },
                            { id: "delete", label: "\u5220\u9664\u6574\u90E8\u5267", danger: true, disabled: busy }
                          ],
                          anchor: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                            "button",
                            {
                              type: "button",
                              className: "cs-row-more",
                              "data-open": menuFor === project.id,
                              "aria-label": "\u5267\u76EE\u64CD\u4F5C",
                              onClick: (e) => {
                                e.stopPropagation();
                                setMenuFor((m) => m === project.id ? null : project.id);
                              },
                              children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_dsh_client_ui_primitives3.IconEllipsisOutline16, { size: 16 })
                            }
                          )
                        }
                      )
                    ] })
                  ]
                }
              ),
              open2 && /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)("div", { className: "cs-eps", children: [
                eps.length === 0 && (addBusy ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Skeleton, { shape: "rail", rows: 1, label: "\u6B63\u5728\u65B0\u589E\u5267\u96C6" }) : /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "cs-ep-empty", children: "\uFF08\u8FD8\u6CA1\u6709\u5267\u96C6\uFF09" })),
                eps.map((ep) => /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("div", { className: "cs-ep-row", "data-active": ep.id === episodeId, children: renaming === ep.id ? /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                  RenameField,
                  {
                    initial: ep.title || `\u7B2C${ep.idx}\u96C6`,
                    className: "cs-rename cs-rename-ep",
                    onCancel: () => setRenaming(null),
                    onCommit: async (title) => {
                      setRenaming(null);
                      if (title === ep.title) return;
                      setBusyProject(ep.id);
                      try {
                        await api.episodeRename({ id: ep.id, title });
                        await refresh();
                      } catch (e) {
                        notify("\u6539\u540D\u5931\u8D25\uFF1A" + String(e), true);
                      } finally {
                        setBusyProject(null);
                      }
                    }
                  }
                ) : /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(import_jsx_runtime3.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime3.jsxs)(
                    "button",
                    {
                      type: "button",
                      className: "cs-ep",
                      onClick: () => onOpenEpisode(project.id, ep.id),
                      title: ep.title,
                      children: [
                        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cs-ep-idx", children: ep.idx }),
                        /* @__PURE__ */ (0, import_jsx_runtime3.jsx)("span", { className: "cs-ep-name", children: ep.title || `\u7B2C${ep.idx}\u96C6` }),
                        busyProject === ep.id && /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(Spinner, { size: 12 })
                      ]
                    }
                  ),
                  /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                    import_dsh_client_ui_primitives3.Menu,
                    {
                      open: menuFor === ep.id,
                      portal: true,
                      align: "end",
                      onClose: () => setMenuFor(null),
                      onSelect: (id) => {
                        setMenuFor(null);
                        if (id === "rename") setRenaming(ep.id);
                        if (id === "delete") requestRemoveEpisode(ep);
                      },
                      items: [
                        { id: "rename", label: "\u91CD\u547D\u540D\u672C\u96C6" },
                        { type: "separator", id: "s1" },
                        { id: "delete", label: "\u5220\u9664\u672C\u96C6", danger: true, disabled: busy }
                      ],
                      anchor: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
                        "button",
                        {
                          type: "button",
                          className: "cs-row-more",
                          "data-open": menuFor === ep.id,
                          "aria-label": `\u7B2C${ep.idx}\u96C6\u64CD\u4F5C`,
                          onClick: (e) => {
                            e.stopPropagation();
                            setMenuFor((m) => m === ep.id ? null : ep.id);
                          },
                          children: /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(import_dsh_client_ui_primitives3.IconEllipsisOutline16, { size: 16 })
                        }
                      )
                    }
                  )
                ] }) }, ep.id))
              ] })
            ] }, project.id);
          })
        ] })
      ] });
    }
    function RenameField({ initial, onCommit, onCancel, className = "cs-rename" }) {
      const [value, setValue] = React3.useState(initial);
      const ref = React3.useRef(null);
      React3.useEffect(() => {
        ref.current?.focus();
        ref.current?.select();
      }, []);
      const commit = () => {
        const next = value.trim();
        if (next === "") {
          onCancel();
          return;
        }
        void onCommit(next);
      };
      return /* @__PURE__ */ (0, import_jsx_runtime3.jsx)(
        "input",
        {
          ref,
          className,
          value,
          onClick: (e) => e.stopPropagation(),
          onChange: (e) => setValue(e.target.value),
          onBlur: commit,
          onKeyDown: (e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              onCancel();
            }
          }
        }
      );
    }

    // src/client/ScriptEditor.tsx
    var React6 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives5 = require("@deepseek-ai/dsh-client-ui-primitives");

    // src/client/ui.tsx
    var React4 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives4 = require("@deepseek-ai/dsh-client-ui-primitives");
    var import_jsx_runtime4 = require("react/jsx-runtime");
    function Card({ title, note, actions, children, className }) {
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("section", { className: className ? `cs-card ${className}` : "cs-card", children: [
        (title !== void 0 || actions !== void 0) && /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("header", { className: "cs-card-head", children: [
          title !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cs-card-title", children: title }),
          note !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cs-card-note", children: note }),
          actions !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cs-card-actions", children: actions })
        ] }),
        children
      ] });
    }
    function Field({ label, wide, children }) {
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)("label", { className: wide === true ? "cs-field cs-field-wide" : "cs-field", children: [
        /* @__PURE__ */ (0, import_jsx_runtime4.jsx)("span", { className: "cs-label", children: label }),
        children
      ] });
    }
    function ConfirmDialog({ request, onClose }) {
      const [busy, setBusy] = React4.useState(false);
      React4.useEffect(() => {
        setBusy(false);
      }, [request]);
      if (request === null) return null;
      const run = async () => {
        setBusy(true);
        try {
          await request.onConfirm();
          onClose();
        } finally {
          setBusy(false);
        }
      };
      return /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
        import_dsh_client_ui_primitives4.Modal,
        {
          open: true,
          onClose,
          title: request.title,
          closeLabel: "\u5173\u95ED",
          description: request.description,
          footer: /* @__PURE__ */ (0, import_jsx_runtime4.jsxs)(import_jsx_runtime4.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(import_dsh_client_ui_primitives4.Button, { variant: "ghost", onClick: onClose, disabled: busy, children: "\u53D6\u6D88" }),
            /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
              import_dsh_client_ui_primitives4.Button,
              {
                variant: "primary",
                onClick: () => {
                  void run();
                },
                disabled: busy,
                icon: busy ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(Spinner, { size: 16 }) : void 0,
                className: request.danger === true ? "cs-btn-confirm-danger" : void 0,
                children: busy ? "\u5904\u7406\u4E2D\u2026" : request.confirmLabel ?? "\u786E\u5B9A"
              }
            )
          ] })
        }
      );
    }
    function useToast() {
      const [state, setState] = React4.useState(null);
      const seq = React4.useRef(0);
      const notify = React4.useCallback((text, bad = false) => {
        seq.current += 1;
        setState({ seq: seq.current, text, bad });
      }, []);
      const node = state === null ? null : /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(
        import_dsh_client_ui_primitives4.Toast,
        {
          text: state.text,
          icon: state.bad ? /* @__PURE__ */ (0, import_jsx_runtime4.jsx)(import_dsh_client_ui_primitives4.IconWarningOutline16, { size: 16 }) : void 0,
          onDone: () => setState((s) => s !== null && s.seq === state.seq ? null : s)
        },
        state.seq
      );
      return { notify, node };
    }

    // src/client/icons.tsx
    var import_jsx_runtime5 = require("react/jsx-runtime");
    function GlyphChat({ size = 15, className }) {
      return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", className, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "path",
        {
          d: "M8 2.4c3.2 0 5.6 2 5.6 4.7 0 2.7-2.4 4.7-5.6 4.7-.53 0-1.05-.05-1.53-.15l-2.4 1.3a.4.4 0 0 1-.59-.42l.33-1.86C2.99 9.85 2.4 8.6 2.4 7.1 2.4 4.4 4.8 2.4 8 2.4Z",
          stroke: "currentColor",
          strokeWidth: "1.3",
          strokeLinejoin: "round"
        }
      ) });
    }
    function GlyphClapper({ size = 15, className }) {
      return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", className, "aria-hidden": "true", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "1.6", y: "6.1", width: "12.8", height: "7.6", rx: "1.6", stroke: "currentColor", strokeWidth: "1.3" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("rect", { x: "1.6", y: "2.6", width: "12.8", height: "3.5", rx: "1", stroke: "currentColor", strokeWidth: "1.3" }),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("path", { d: "m5.6 2.6-1.6 3.5M9.9 2.6 8.3 6.1", stroke: "currentColor", strokeWidth: "1.2", strokeLinecap: "round" })
      ] });
    }
    function GlyphEye({ size = 16, className }) {
      return /* @__PURE__ */ (0, import_jsx_runtime5.jsxs)("svg", { width: size, height: size, viewBox: "0 0 16 16", fill: "none", className, "aria-hidden": "true", children: [
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
          "path",
          {
            d: "M1.6 8s2.5-4.2 6.4-4.2S14.4 8 14.4 8s-2.5 4.2-6.4 4.2S1.6 8 1.6 8Z",
            stroke: "currentColor",
            strokeWidth: "1.4",
            strokeLinejoin: "round"
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("circle", { cx: "8", cy: "8", r: "1.9", stroke: "currentColor", strokeWidth: "1.4" })
      ] });
    }
    function GlyphMengxu({ size = 24, className }) {
      return /* @__PURE__ */ (0, import_jsx_runtime5.jsx)("svg", { width: size, height: size, viewBox: "10 11 160 160", fill: "none", className, "aria-hidden": "true", children: /* @__PURE__ */ (0, import_jsx_runtime5.jsx)(
        "path",
        {
          d: "M43 48h63c17 0 30 13 30 30v12H83c-14 0-25 11-25 25v19h79",
          stroke: "#5E79D4",
          strokeWidth: "22",
          strokeLinecap: "round",
          strokeLinejoin: "round"
        }
      ) });
    }

    // src/client/scriptDraft.ts
    var React5 = __toESM(require("react"), 1);
    var MIN_SHOTS = 4;
    var BLANK_SHOT = {
      characters: [],
      scene: "",
      blocking: "",
      anchor: "",
      motionPrompt: "",
      duration: 5,
      subtitleText: "",
      subtitleSize: 15,
      subtitleColor: "#FFFFFF",
      status: "pending"
    };
    function seedOf(story) {
      return [
        story?.episode?.id ?? "",
        story?.episode?.updatedAt ?? 0,
        story?.shots?.length ?? 0
      ].join(":");
    }
    function normalizeShots(story) {
      return (story?.shots ?? []).map((s) => ({
        id: s.id,
        characters: s.characters ?? [],
        scene: s.scene ?? "",
        blocking: s.blocking ?? "",
        anchor: s.anchor ?? "",
        motionPrompt: s.motionPrompt ?? "",
        duration: s.duration ?? 5,
        subtitleText: s.subtitleText ?? "",
        subtitleSize: s.subtitleSize ?? 15,
        subtitleColor: s.subtitleColor ?? "#FFFFFF",
        status: s.status,
        error: s.error,
        imageUrl: s.imageUrl,
        videoUrl: s.videoUrl
      }));
    }
    function fingerprint(title, logline, shots) {
      return JSON.stringify([
        title,
        logline,
        shots.map((s) => [s.id ?? "", s.characters, s.scene, s.blocking, s.anchor, s.motionPrompt, s.duration, s.subtitleText, s.subtitleSize, s.subtitleColor])
      ]);
    }
    function useScriptDraft(story) {
      const key = seedOf(story);
      const [seed, setSeed] = React5.useState(key);
      const [title, setTitle] = React5.useState(story?.episode?.title ?? "");
      const [logline, setLogline] = React5.useState(story?.episode?.logline ?? "");
      const [shots, setShots] = React5.useState(() => normalizeShots(story));
      const [baseline, setBaseline] = React5.useState(() => fingerprint(story?.episode?.title ?? "", story?.episode?.logline ?? "", normalizeShots(story)));
      if (seed !== key) {
        const nextShots = normalizeShots(story);
        setSeed(key);
        setTitle(story?.episode?.title ?? "");
        setLogline(story?.episode?.logline ?? "");
        setShots(nextShots);
        setBaseline(fingerprint(story?.episode?.title ?? "", story?.episode?.logline ?? "", nextShots));
      }
      const current = fingerprint(title, logline, shots);
      return {
        title,
        setTitle,
        logline,
        setLogline,
        shots,
        patchShot(index, key2, value) {
          setShots((ss) => ss.map((s, i) => i === index ? { ...s, [key2]: value } : s));
        },
        toggleShotCharacter(index, name2) {
          setShots((ss) => ss.map((s, i) => {
            if (i !== index) return s;
            const has = s.characters.includes(name2);
            return { ...s, characters: has ? s.characters.filter((n) => n !== name2) : [...s.characters, name2] };
          }));
        },
        /** 在第 index 镜之后插入一个空镜（无 id，保存时由服务端新建）。 */
        insertShotAfter(index) {
          setShots((ss) => [...ss.slice(0, index + 1), { ...BLANK_SHOT }, ...ss.slice(index + 1)]);
        },
        /** 删除第 index 镜。视频段是首尾帧链式的，服务端保存时会清掉受影响的 videoUrl。 */
        removeShot(index) {
          setShots((ss) => ss.filter((_, i) => i !== index));
        },
        dirty: current !== baseline,
        validate() {
          if (shots.length === 0) return "\u8FD9\u4E00\u96C6\u8FD8\u6CA1\u6709\u5206\u955C";
          return null;
        },
        payload() {
          return {
            episode: { title, logline },
            shots: shots.map((s) => ({
              id: s.id,
              characters: s.characters,
              scene: s.scene,
              blocking: s.blocking,
              anchor: s.anchor,
              motionPrompt: s.motionPrompt,
              duration: s.duration,
              subtitleText: s.subtitleText,
              subtitleSize: s.subtitleSize,
              subtitleColor: s.subtitleColor
            }))
          };
        },
        markSaved() {
          setBaseline(current);
        }
      };
    }

    // src/client/ScriptEditor.tsx
    var import_jsx_runtime6 = require("react/jsx-runtime");
    function ScriptEditor({ draft, cast, stylePrefix, liveById, disabled, generating, running, onOpenSeries, onViewShot, requestRemoveShot }) {
      const [open2, setOpen] = React6.useState({});
      const allOpen = draft.shots.length > 0 && draft.shots.every((_, i) => open2[i] === true);
      const count2 = draft.shots.length;
      const lastCount = React6.useRef(count2);
      React6.useEffect(() => {
        if (lastCount.current !== count2) {
          lastCount.current = count2;
          setOpen({});
        }
      }, [count2]);
      return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(import_jsx_runtime6.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(Card, { title: "\u672C\u96C6\u4FE1\u606F", children: [
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cs-grid2", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Field, { label: "\u672C\u96C6\u6807\u9898", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "input",
              {
                className: "cs-in",
                value: draft.title,
                disabled,
                onChange: (e) => draft.setTitle(e.target.value),
                placeholder: "\u8FD9\u4E00\u96C6\u53EB\u4EC0\u4E48"
              }
            ) }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Field, { label: "\u672C\u96C6\u6897\u6982", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "input",
              {
                className: "cs-in",
                value: draft.logline,
                disabled,
                onChange: (e) => draft.setLogline(e.target.value),
                placeholder: "\u4E00\u53E5\u8BDD\u8BB2\u6E05\u8FD9\u4E00\u96C6\u53D1\u751F\u4E86\u4EC0\u4E48"
              }
            ) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cs-inherit", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cs-inherit-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-label", children: "\u5168\u5267\u73ED\u5E95" }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-chips", children: cast.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-card-note", children: "\u8FD8\u6CA1\u6709\u73ED\u5E95" }) : cast.map((c) => /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "cs-chip", "data-static": "true", children: [
                c.refUrl != null && c.refUrl !== "" && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Img, { className: "cs-chip-face", src: c.refUrl, alt: "" }),
                c.name
              ] }, c.id ?? c.name)) })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cs-inherit-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-label", children: "\u7EDF\u4E00\u98CE\u683C\u8BCD" }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-inherit-text", children: stylePrefix || "\uFF08\u672A\u8BBE\u7F6E\uFF09" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.Button, { size: "sm", variant: "ghost", onClick: onOpenSeries, icon: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.IconRightUpOutline14, { size: 14 }), children: "\u53BB\u5267\u8BBE\u5B9A\u91CC\u4FEE\u6539" })
          ] })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
          Card,
          {
            title: "\u5206\u955C",
            note: `${draft.shots.length} \u955C${draft.shots.length < MIN_SHOTS ? `\uFF08\u5C11\u4E8E ${MIN_SHOTS} \u955C\u65E0\u6CD5\u751F\u6210\u672C\u96C6\uFF09` : ""}`,
            actions: draft.shots.length > 0 ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              import_dsh_client_ui_primitives5.Button,
              {
                size: "sm",
                variant: "ghost",
                onClick: () => setOpen(allOpen ? {} : Object.fromEntries(draft.shots.map((_, i) => [i, true]))),
                children: allOpen ? "\u5168\u90E8\u6536\u8D77" : "\u5168\u90E8\u5C55\u5F00"
              }
            ) : void 0,
            children: [
              draft.shots.length === 0 ? (
                // 写一集要 1~2 分钟。这期间原来一直挂着「这一集还没有分镜…点这里
                // 生成」——用户刚点完生成，界面却在劝他去生成，最自然的反应是再点
                // 一次。骨架屏在这儿是必需品，不是修饰。
                generating ? /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Skeleton, { shape: "row", rows: 4, label: "\u6B63\u5728\u5199\u672C\u96C6\u5206\u955C" }) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cs-card-note", children: "\u8FD9\u4E00\u96C6\u8FD8\u6CA1\u6709\u5206\u955C\u3002\u5728\u4E0A\u9762\u5199\u4E00\u53E5\u300C\u8FD9\u96C6\u60F3\u6F14\u4EC0\u4E48\u300D\u751F\u6210\uFF0C\u6216\u624B\u52A8\u52A0\u4E00\u955C\u3002" })
              ) : /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cs-shots", "aria-busy": running, children: draft.shots.map((s, i) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                ShotCard,
                {
                  index: i,
                  shot: s,
                  live: (s.id !== void 0 ? liveById.get(s.id) : void 0) ?? {},
                  cast,
                  draft,
                  disabled,
                  open: open2[i] === true,
                  running,
                  onToggle: () => setOpen((o) => ({ ...o, [i]: !(o[i] === true) })),
                  onView: onViewShot,
                  onRemove: () => requestRemoveShot(i)
                },
                s.id ?? `new-${i}`
              )) }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { style: { marginTop: 10 }, children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                import_dsh_client_ui_primitives5.Button,
                {
                  size: "sm",
                  variant: "outline",
                  icon: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.IconPlusOutline16, { size: 14 }),
                  disabled,
                  onClick: () => draft.insertShotAfter(draft.shots.length - 1),
                  children: "\u672B\u5C3E\u52A0\u4E00\u955C"
                }
              ) })
            ]
          }
        )
      ] });
    }
    var SHOT_TONE = {
      failed: "err",
      video_ready: "ok",
      image_ready: "run"
    };
    var SHOT_LABEL = {
      pending: "\u5F85\u751F\u6210",
      image_ready: "\u5DF2\u51FA\u56FE",
      video_ready: "\u5DF2\u51FA\u7247",
      failed: "\u5931\u8D25"
    };
    function shotStatusLabel(status, hasImage) {
      if (status === "failed") return hasImage ? "\u51FA\u7247\u5931\u8D25" : "\u51FA\u56FE\u5931\u8D25";
      return SHOT_LABEL[status] ?? status;
    }
    function ShotCard({ index, shot, live, cast, draft, disabled, open: open2, running, onToggle, onView, onRemove }) {
      const status = live.status ?? shot.status ?? "";
      const error = live.error ?? shot.error;
      const imageUrl = live.imageUrl !== void 0 ? live.imageUrl : shot.imageUrl;
      const tone = SHOT_TONE[status];
      return /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("article", { className: "cs-shot", "data-open": open2, children: [
        /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
          "header",
          {
            className: "cs-shot-head",
            role: "button",
            tabIndex: 0,
            "aria-expanded": open2,
            onClick: onToggle,
            onKeyDown: (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onToggle();
              }
            },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-shot-no", children: index + 1 }),
              imageUrl != null && imageUrl !== "" ? (
                // 缩略图只有 18×32，不点开根本看不清画面对不对。
                // stopPropagation：点图是"看大图"，不该顺带把这一镜折叠/展开。
                /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)(
                  "button",
                  {
                    type: "button",
                    className: "cs-shot-thumb-btn",
                    title: `\u770B\u5927\u56FE\uFF1A\u955C ${index + 1}`,
                    onClick: (e) => {
                      e.stopPropagation();
                      onView(index + 1, imageUrl);
                    },
                    children: [
                      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Img, { className: "cs-shot-thumb", src: imageUrl, alt: "" }),
                      /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-eye", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(GlyphEye, { size: 11 }) })
                    ]
                  }
                )
              ) : null,
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-shot-line", "data-empty": (shot.subtitleText ?? "") === "", children: shot.subtitleText !== "" ? shot.subtitleText : shot.imagePrompt !== "" ? shot.imagePrompt : "\uFF08\u7A7A\u955C\uFF0C\u70B9\u5F00\u586B\u5199\uFF09" }),
              running && (status === "" || status === "pending") && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "cs-tag", "data-tone": "run", children: [
                /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Spinner, { size: 12 }),
                "\u6392\u961F\u4E2D"
              ] }),
              status !== "" && status !== "pending" && // 失败原因可能是一整段（方舟风控拒绝那类），标题行只放"失败"两个字，
              // 全文进 title 与展开后的错误条，否则整行会被一条报错撑爆。
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-tag", "data-tone": tone, title: status === "failed" ? String(error ?? "") : void 0, children: shotStatusLabel(status, imageUrl != null && imageUrl !== "") }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "cs-shot-dur", children: [
                shot.duration,
                "s"
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-iconbtn", style: { transform: open2 ? "rotate(180deg)" : void 0, transition: "transform .16s" }, children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.IconChevronDownOutline14, { size: 14 }) })
            ]
          }
        ),
        open2 && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cs-shot-body", children: [
          status === "failed" && (error ?? "") !== "" && /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("div", { className: "cs-shot-err", children: error }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Field, { label: "\u53F0\u8BCD / \u5B57\u5E55", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "textarea",
            {
              className: "cs-in",
              rows: 2,
              value: shot.subtitleText,
              disabled,
              placeholder: "\u8FD9\u4E00\u955C\u8BF4\u7684\u8BDD",
              onChange: (e) => draft.patchShot(index, "subtitleText", e.target.value)
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Field, { label: "\u573A\u666F", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "textarea",
            {
              className: "cs-in",
              rows: 2,
              value: shot.scene,
              disabled,
              placeholder: "\u5730\u70B9\u3001\u65F6\u6BB5\u3001\u5149\u7EBF\u3001\u5173\u952E\u9648\u8BBE",
              onChange: (e) => draft.patchShot(index, "scene", e.target.value)
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Field, { label: "\u4EBA\u7269\u7AD9\u4F4D", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "textarea",
            {
              className: "cs-in",
              rows: 2,
              value: shot.blocking,
              disabled,
              placeholder: "\u8C01\u5728\u753B\u6846\u54EA\u4E00\u4FA7\u3001\u76F8\u8DDD\u591A\u8FDC\u3001\u671D\u5411\u3001\u8C01\u5728\u524D\u666F\u8C01\u5728\u7EB5\u6DF1\u5904",
              onChange: (e) => draft.patchShot(index, "blocking", e.target.value)
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Field, { label: "\u4EBA\u7269\u4E0E\u573A\u666F", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "textarea",
            {
              className: "cs-in",
              rows: 2,
              value: shot.anchor,
              disabled,
              placeholder: "\u628A\u4EBA\u951A\u5728\u5177\u4F53\u7269\u4EF6\u4E0A\uFF1A\u5750\u5728\u6C99\u53D1\u5DE6\u7AEF\u3001\u80CC\u62B5\u7A97\u6846",
              onChange: (e) => draft.patchShot(index, "anchor", e.target.value)
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(Field, { label: "\u8FD0\u955C / \u52A8\u6548", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
            "textarea",
            {
              className: "cs-in",
              rows: 2,
              value: shot.motionPrompt,
              disabled,
              placeholder: "\u955C\u5934\u600E\u4E48\u52A8\uFF1A\u63A8\u62C9\u6447\u79FB\u3001\u4EBA\u7269\u52A8\u4F5C",
              onChange: (e) => draft.patchShot(index, "motionPrompt", e.target.value)
            }
          ) }),
          cast.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cs-inline", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-label", children: "\u51FA\u573A\u89D2\u8272" }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsx)("span", { className: "cs-chips", children: cast.map((c) => /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
              "button",
              {
                type: "button",
                className: "cs-chip",
                "data-on": shot.characters.includes(c.name),
                disabled,
                onClick: () => draft.toggleShotCharacter(index, c.name),
                children: c.name
              },
              c.id ?? c.name
            )) })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("div", { className: "cs-shot-foot", children: [
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "cs-inline", children: [
              "\u65F6\u957F",
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                "input",
                {
                  className: "cs-in cs-in-num",
                  type: "number",
                  min: 1,
                  max: 30,
                  value: shot.duration,
                  disabled,
                  onChange: (e) => draft.patchShot(index, "duration", Number(e.target.value))
                }
              ),
              "\u79D2"
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "cs-inline", children: [
              "\u5B57\u53F7",
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                "input",
                {
                  className: "cs-in cs-in-num",
                  type: "number",
                  min: 8,
                  max: 48,
                  value: shot.subtitleSize,
                  disabled,
                  onChange: (e) => draft.patchShot(index, "subtitleSize", Number(e.target.value))
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "cs-inline", children: [
              "\u5B57\u5E55\u8272",
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                "input",
                {
                  className: "cs-in-color",
                  type: "color",
                  value: shot.subtitleColor,
                  disabled,
                  onChange: (e) => draft.patchShot(index, "subtitleColor", e.target.value)
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime6.jsxs)("span", { className: "cs-shot-foot-right", children: [
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: "\u5728\u8FD9\u4E00\u955C\u4E4B\u540E\u63D2\u5165\u65B0\u955C", side: "top", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                "button",
                {
                  type: "button",
                  className: "cs-iconbtn",
                  disabled,
                  "aria-label": "\u63D2\u5165\u65B0\u955C",
                  onClick: () => draft.insertShotAfter(index),
                  children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.IconPlusOutline16, { size: 16 })
                }
              ) }),
              /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.Tooltip, { label: "\u5220\u9664\u8FD9\u4E00\u955C", side: "top", children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(
                "button",
                {
                  type: "button",
                  className: "cs-iconbtn cs-btn-danger",
                  disabled,
                  "aria-label": "\u5220\u9664\u8FD9\u4E00\u955C",
                  onClick: onRemove,
                  children: /* @__PURE__ */ (0, import_jsx_runtime6.jsx)(import_dsh_client_ui_primitives5.IconTrashOutline16, { size: 16 })
                }
              ) })
            ] })
          ] })
        ] })
      ] });
    }

    // src/client/SeriesView.tsx
    var React7 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives6 = require("@deepseek-ai/dsh-client-ui-primitives");

    // src/client/autopilotState.ts
    var STAGE_LABEL = {
      images: "\u51FA\u56FE",
      videos: "\u51FA\u7247",
      bgm: "\u914D\u4E50",
      draft: "\u526A\u6620\u8349\u7A3F",
      mp4: "\u5408\u6210\u6210\u7247",
      repair: "\u6536\u5C3E"
    };
    function stageLabel(stage) {
      if (stage === null) return null;
      return STAGE_LABEL[stage] ?? stage;
    }
    function autopilotLabel(a) {
      if (a.phase === "script") return `\u5199\u7B2C ${a.currentIdx ?? "?"} \u96C6 \xB7 ${a.scriptDone}/${a.scriptTotal}`;
      if (a.phase === "media") {
        const st = stageLabel(a.stage);
        return `\u7B2C ${a.currentIdx ?? "?"} \u96C6${st !== null ? " \xB7 " + st : ""} \xB7 ${a.mediaDone}/${a.mediaTotal}`;
      }
      return "\u51C6\u5907\u4E2D";
    }
    function autopilotPausedWhere(a) {
      if (a.currentIdx === null) return "\u5DF2\u6682\u505C";
      return `\u5DF2\u6682\u505C\u5728\u7B2C ${a.currentIdx} \u96C6\uFF08${a.phase === "media" ? "\u51FA\u7247" : "\u5199\u5267\u672C"}\uFF09`;
    }
    function autopilotEndMessage(a) {
      const did = [
        a.scriptDone > 0 ? `\u5199\u597D ${a.scriptDone} \u96C6\u5267\u672C` : null,
        a.mediaDone > 0 ? `\u51FA\u7247 ${a.mediaDone} \u96C6` : null
      ].filter((x) => x !== null).join("\uFF0C");
      const tail = a.failed > 0 ? `\uFF1B${a.failed} \u96C6\u51FA\u7247\u5931\u8D25\uFF0C\u8FDB\u90A3\u4E00\u96C6\u70B9\u300C\u751F\u6210\u672C\u96C6\u300D\u53EF\u5355\u72EC\u91CD\u8BD5` : "";
      if (a.status === "completed") return (did === "" ? "\u6CA1\u6709\u8981\u505A\u7684\u4E8B" : `\u4E00\u6761\u9F99\u5B8C\u6210\uFF1A${did}`) + tail;
      if (a.status === "paused") return `\u5DF2\u6682\u505C${did === "" ? "" : "\uFF1A" + did}\uFF0C\u70B9\u300C\u7EE7\u7EED\u300D\u63A5\u7740\u8DD1` + tail;
      if (a.status === "cancelled") return (did === "" ? "\u5DF2\u505C\u6B62\uFF0C\u8FD9\u4E00\u8D9F\u8FD8\u6CA1\u505A\u5B8C\u4EFB\u4F55\u4E00\u6B65" : `\u5DF2\u505C\u6B62\uFF1A${did}\uFF0C\u5DF2\u4FDD\u7559`) + tail;
      return a.error ?? "\u4E00\u6761\u9F99\u5931\u8D25";
    }

    // src/client/SeriesView.tsx
    var import_jsx_runtime7 = require("react/jsx-runtime");
    function SeriesView({
      draft,
      castLive,
      episodes,
      disabled,
      onOpenEpisode,
      onAddEpisode,
      requestRemoveEpisode,
      requestRemoveCastMember,
      requestRemoveSeries,
      auto,
      onViewPortrait,
      generating,
      addBusy
    }) {
      const autoRunning = auto !== null && auto.status === "running";
      const byIdx = new Map((auto?.episodes ?? []).map((r) => [r.idx, r]));
      return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Card, { title: "\u5267\u8BBE\u5B9A", note: "\u8FD9\u4E00\u90E8\u5267\u5171\u7528\u8FD9\u4E00\u4EFD\u8BBE\u5B9A\uFF0C\u6BCF\u4E00\u96C6\u90FD\u6309\u5B83\u6765\u5199", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cs-grid2", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Field, { label: "\u5267\u540D", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            "input",
            {
              className: "cs-in",
              value: draft.title,
              disabled,
              onChange: (e) => draft.setTitle(e.target.value),
              placeholder: "\u8FD9\u90E8\u5267\u53EB\u4EC0\u4E48"
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Field, { label: "\u7EDF\u4E00\u98CE\u683C\u8BCD\uFF08\u62FC\u5728\u6BCF\u5F20\u5206\u955C\u56FE\u63D0\u793A\u8BCD\u6700\u524D\u9762\uFF09", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            "input",
            {
              className: "cs-in",
              value: draft.stylePrefix,
              disabled,
              onChange: (e) => draft.setStylePrefix(e.target.value),
              placeholder: "\u7535\u5F71\u5267\u7167\u5199\u5B9E\u8D28\u611F\uFF0C\u6570\u5B57CG\u7535\u5F71\u5149\u5F71\uFF0C\u7AD6\u6784\u56FE 9:16"
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Field, { label: "\u5168\u5267\u4E3B\u7EBF\uFF08\u4EBA\u7269\u5173\u7CFB\u3001\u6838\u5FC3\u77DB\u76FE\u3001\u5F80\u4E0B\u80FD\u600E\u4E48\u8D70\uFF09", wide: true, children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            "textarea",
            {
              className: "cs-in",
              rows: 3,
              value: draft.synopsis,
              disabled,
              onChange: (e) => draft.setSynopsis(e.target.value),
              placeholder: "\u5199\u5B8C\u8FD9\u4E00\u6BB5\uFF0C\u540E\u9762\u6BCF\u4E00\u96C6\u90FD\u4F1A\u987A\u7740\u5B83\u5F80\u4E0B\u7F16"
            }
          ) })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          Card,
          {
            title: "\u89D2\u8272\u73ED\u5E95",
            note: draft.cast.length > 0 ? `${draft.cast.length} \u4F4D \xB7 \u5B9A\u5986\u56FE\u5168\u5267\u5171\u7528` : void 0,
            actions: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.Button, { size: "sm", variant: "ghost", disabled, icon: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconPlusOutline16, { size: 14 }), onClick: () => draft.addMember(), children: "\u52A0\u4E00\u4F4D" }),
            children: [
              draft.cast.length === 0 && (generating ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Skeleton, { shape: "row", rows: 3, label: "\u6B63\u5728\u751F\u6210\u89D2\u8272\u73ED\u5E95" }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cs-card-note", children: "\u8FD8\u6CA1\u6709\u73ED\u5E95\u3002\u5728\u4E0A\u9762\u5199\u4E00\u53E5\u8BDD\u6897\u6982\u751F\u6210\u5267\u8BBE\u5B9A\uFF0C\u6216\u624B\u52A8\u52A0\u4E00\u4F4D\u3002" })),
              draft.cast.map((c, i) => {
                const live = castLive.get(c.name);
                const hasFace = c.refUrl != null && c.refUrl !== "";
                const failed = !hasFace && live?.status === "failed";
                return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(React7.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cs-char", children: [
                    c.refUrl != null && c.refUrl !== "" ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
                      "button",
                      {
                        type: "button",
                        className: "cs-char-face cs-char-face-btn",
                        title: `\u770B${c.name}\u7684\u5B9A\u5986\u56FE`,
                        onClick: () => onViewPortrait(c.name, c.refUrl),
                        children: [
                          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                            Img,
                            {
                              src: c.refUrl,
                              alt: c.name,
                              fallback: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-char-face", children: c.name.slice(0, 1) || "?" })
                            }
                          ),
                          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-eye", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(GlyphEye, { size: 14 }) })
                        ]
                      }
                    ) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-char-face", children: c.name.slice(0, 1) || "?" }),
                    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                      "input",
                      {
                        className: "cs-in cs-char-name",
                        value: c.name,
                        disabled,
                        onChange: (e) => draft.renameMember(i, e.target.value),
                        placeholder: "\u89D2\u8272\u540D"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                      "input",
                      {
                        className: "cs-in cs-char-look",
                        value: c.appearance,
                        disabled,
                        onChange: (e) => draft.setAppearance(i, e.target.value),
                        placeholder: "\u5916\u5F62\u63CF\u8FF0\uFF1A\u5E74\u9F84\u3001\u53D1\u578B\u3001\u670D\u88C5\u3001\u6C14\u8D28\u2026"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-tag", "data-tone": hasFace ? "ok" : failed ? "err" : void 0, children: hasFace ? "\u5DF2\u5B9A\u5986" : failed ? "\u5B9A\u5986\u5931\u8D25" : "\u5F85\u5B9A\u5986" }),
                    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.Tooltip, { label: "\u4ECE\u73ED\u5E95\u79FB\u9664", side: "top", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "cs-iconbtn cs-btn-danger",
                        disabled,
                        "aria-label": "\u4ECE\u73ED\u5E95\u79FB\u9664",
                        onClick: () => requestRemoveCastMember(i),
                        children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconTrashOutline16, { size: 16 })
                      }
                    ) })
                  ] }),
                  failed && (live?.error ?? "") !== "" && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cs-char-err", children: live.error })
                ] }, c.id ?? `new-${i}`);
              }),
              draft.cast.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cs-card-note", style: { marginTop: 8 }, children: "\u5B9A\u5986\u56FE\u53EA\u51FA\u4E00\u6B21\uFF0C\u6240\u6709\u5267\u96C6\u5171\u7528\u540C\u4E00\u5F20\u2014\u2014\u8FD9\u662F\u8DE8\u96C6\u4EBA\u7269\u957F\u5F97\u4E00\u6837\u7684\u524D\u63D0\u3002 \u6539\u89D2\u8272\u540D\u6216\u6362\u5916\u5F62\u540E\u9700\u8981\u91CD\u65B0\u751F\u6210\u5B9A\u5986\u56FE\u3002" })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(
          Card,
          {
            title: "\u5267\u96C6",
            note: episodes.length > 0 ? `\u5171 ${episodes.length} \u96C6` : void 0,
            actions: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
              import_dsh_client_ui_primitives6.Button,
              {
                size: "sm",
                variant: "outline",
                disabled: disabled || addBusy,
                onClick: onAddEpisode,
                icon: addBusy ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Spinner, { size: 14 }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconPlusOutline16, { size: 14 }),
                children: addBusy ? "\u65B0\u589E\u4E2D" : "\u65B0\u589E\u4E00\u96C6"
              }
            ),
            children: [
              auto !== null && (autoRunning || auto.status === "paused" || auto.status === "failed") && /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cs-batchbar", "data-tone": auto.status === "failed" ? "err" : auto.status === "paused" ? "warn" : "run", children: autoRunning ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconLoadingOutline16, { size: 14, className: "cs-spin" }),
                auto.phase === "media" ? `\u6B63\u5728\u7ED9\u7B2C ${auto.currentIdx} \u96C6${stageLabel(auto.stage) ?? "\u51FA\u7247"}\u2026\uFF08${auto.mediaDone}/${auto.mediaTotal} \u96C6\uFF09\u51FA\u7247\u4E00\u96C6\u5341\u51E0\u5206\u949F\u8D77` : `\u6B63\u5728\u5199\u7B2C ${auto.currentIdx} \u96C6\u2026\uFF08${auto.scriptDone}/${auto.scriptTotal} \u96C6\uFF09\u6BCF\u96C6\u7EA6 1~2 \u5206\u949F`,
                "\uFF0C\u53EF\u5728\u5E95\u680F\u6682\u505C\u6216\u505C\u6B62"
              ] }) : auto.status === "paused" ? /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconWarningOutline16, { size: 14 }),
                autopilotPausedWhere(auto),
                "\u3002\u5DF2\u5B8C\u6210\u7684\u90FD\u4FDD\u7559\uFF0C\u70B9\u5E95\u680F\u300C\u7EE7\u7EED\u300D\u63A5\u7740\u8DD1\u3002"
              ] }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)(import_jsx_runtime7.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconWarningOutline16, { size: 14 }),
                auto.error ?? "\u4E00\u6761\u9F99\u5931\u8D25"
              ] }) }),
              episodes.length === 0 ? generating || addBusy ? /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Skeleton, { shape: "row", rows: 2, label: addBusy ? "\u6B63\u5728\u65B0\u589E\u5267\u96C6" : "\u6B63\u5728\u751F\u6210\u5267\u96C6" }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cs-card-note", children: "\u8FD8\u6CA1\u6709\u5267\u96C6\u3002" }) : /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cs-eplist", children: episodes.map((e) => /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cs-eprow", children: [
                /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("button", { type: "button", className: "cs-eprow-main", onClick: () => onOpenEpisode(e.id), children: [
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "cs-eprow-idx", children: [
                    "\u7B2C ",
                    e.idx,
                    " \u96C6"
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "cs-eprow-body", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-eprow-title", children: e.title || `\u7B2C${e.idx}\u96C6` }),
                    /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-eprow-log", children: e.logline || "\u8FD8\u6CA1\u5199\u8FD9\u4E00\u96C6" })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-eprow-meta", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                    EpisodeTag,
                    {
                      episode: e,
                      state: byIdx.get(e.idx) ?? null,
                      live: autoRunning && auto?.currentIdx === e.idx ? auto?.phase ?? null : null,
                      stage: auto?.stage ?? null
                    }
                  ) }),
                  /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconChevronRightOutline14, { size: 14 })
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.Tooltip, { label: "\u5220\u9664\u8FD9\u4E00\u96C6", side: "top", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
                  "button",
                  {
                    type: "button",
                    className: "cs-iconbtn cs-btn-danger",
                    disabled,
                    "aria-label": "\u5220\u9664\u8FD9\u4E00\u96C6",
                    onClick: () => requestRemoveEpisode(e),
                    children: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconTrashOutline16, { size: 16 })
                  }
                ) })
              ] }, e.id)) })
            ]
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(Card, { title: "\u5371\u9669\u533A", children: /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cs-danger", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cs-danger-body", children: [
            /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("div", { className: "cs-danger-title", children: "\u5220\u9664\u6574\u90E8\u5267" }),
            /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("div", { className: "cs-card-note", children: [
              "\u300C",
              draft.title || "\u8FD9\u90E8\u5267",
              "\u300D\u7684\u5168\u90E8\u5267\u96C6\u3001\u73ED\u5E95\u3001\u5206\u955C\u4E0E\u5DF2\u751F\u6210\u7684\u7D20\u6750\u8BB0\u5F55\u90FD\u4F1A\u4E00\u5E76\u5220\u9664\uFF0C\u65E0\u6CD5\u6062\u590D\u3002"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(
            import_dsh_client_ui_primitives6.Button,
            {
              variant: "outline",
              className: "cs-btn-danger",
              disabled,
              icon: /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconTrashOutline16, { size: 16 }),
              onClick: requestRemoveSeries,
              children: "\u5220\u9664\u6574\u90E8\u5267"
            }
          )
        ] }) })
      ] });
    }
    function EpisodeTag({ episode, state, live, stage }) {
      if (live === "script") {
        return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "cs-tag", "data-tone": "run", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconLoadingOutline16, { size: 12, className: "cs-spin" }),
          "\u5199\u4F5C\u4E2D"
        ] });
      }
      if (live === "media") {
        return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "cs-tag", "data-tone": "run", children: [
          /* @__PURE__ */ (0, import_jsx_runtime7.jsx)(import_dsh_client_ui_primitives6.IconLoadingOutline16, { size: 12, className: "cs-spin" }),
          stageLabel(stage) ?? "\u51FA\u7247",
          "\u4E2D"
        ] });
      }
      if (state?.script === "failed") {
        return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-tag", "data-tone": "err", title: state.note ?? "", children: "\u5199\u4F5C\u5931\u8D25" });
      }
      if (state?.media === "failed") {
        return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-tag", "data-tone": "err", title: state.note ?? "", children: "\u51FA\u7247\u5931\u8D25" });
      }
      if (episode.hasFilm) return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-tag", "data-tone": "ok", children: "\u5DF2\u51FA\u7247" });
      if (episode.shotCount === 0) return /* @__PURE__ */ (0, import_jsx_runtime7.jsx)("span", { className: "cs-tag", children: "\u672A\u5F00\u5199" });
      return /* @__PURE__ */ (0, import_jsx_runtime7.jsxs)("span", { className: "cs-tag", "data-tone": episode.imageReady >= episode.shotCount ? "ok" : void 0, children: [
        episode.imageReady,
        "/",
        episode.shotCount,
        " \u955C\u51FA\u56FE"
      ] });
    }

    // src/client/CanvasView.tsx
    var import_dsh_client_ui_primitives7 = require("@deepseek-ai/dsh-client-ui-primitives");
    var import_jsx_runtime8 = require("react/jsx-runtime");
    var CELL_LABEL = {
      done: "\u5DF2\u5B8C\u6210",
      running: "\u751F\u6210\u4E2D",
      failed: "\u5931\u8D25",
      todo: "\u5F85\u751F\u6210",
      blocked: "\u7B49 ComfyUI"
    };
    function CanvasView({
      seriesDraft,
      draft,
      episodeIdx,
      episodeCount,
      locked,
      genBusy,
      onGenerateScript,
      onOpenMedia
    }) {
      const shots = draft.shots;
      const n = shots.length;
      const frameState = (s) => {
        if (s.imageUrl) return "done";
        if (s.status === "failed") return "failed";
        return "blocked";
      };
      const clipState = (s) => {
        if (s.videoUrl) return "done";
        if (s.status === "failed") return "failed";
        return "blocked";
      };
      const doneFrames = shots.filter((s) => s.imageUrl).length;
      const doneClips = shots.slice(0, Math.max(0, n - 1)).filter((s) => s.videoUrl).length;
      return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film", children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-title", children: [
            seriesDraft.title || "\u672A\u547D\u540D\u5267",
            episodeIdx !== null && /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "cs-film-ep", children: [
              "\u7B2C ",
              episodeIdx,
              " \u96C6"
            ] })
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cs-film-stat", children: n > 0 ? `${n} \u955C \xB7 ${Math.max(0, n - 1)} \u6BB5 \xB7 \u56FE ${doneFrames}/${n} \xB7 \u7247 ${doneClips}/${Math.max(0, n - 1)}` : `${episodeCount} \u96C6 \xB7 \u672C\u96C6\u8FD8\u6CA1\u6709\u5206\u955C` })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-cast", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-lane-name", children: "\u73ED\u5E95" }),
          seriesDraft.cast.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-empty-inline", children: "\u8FD8\u6CA1\u6709\u89D2\u8272 \u2014\u2014 \u5148\u751F\u6210\u5267\u8BBE\u5B9A" }) : seriesDraft.cast.map((c) => /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-chip", title: c.appearance, children: [
            c.refUrl ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("img", { src: c.refUrl, alt: c.name, onClick: () => onOpenMedia(c.refUrl, "image") }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-chip-blank", children: "?" }),
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-chip-name", children: c.name })
          ] }, c.name))
        ] }),
        n === 0 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-blank", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("b", { children: "\u8FD9\u4E00\u96C6\u8FD8\u6CA1\u6709\u5206\u955C" }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("p", { children: "\u5148\u5728\u4E0A\u9762\u5199\u4E00\u53E5\u300C\u8FD9\u4E00\u96C6\u60F3\u6F14\u4EC0\u4E48\u300D\uFF0C\u751F\u6210\u672C\u96C6\u5267\u672C\u3002 \u5267\u672C\u843D\u4E0B\u6765\u4E4B\u540E\uFF0C\u8FD9\u91CC\u4F1A\u6A2A\u7740\u6446\u51FA\u6BCF\u4E00\u955C\u3002" }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(import_dsh_client_ui_primitives7.Button, { variant: "primary", disabled: locked || genBusy, onClick: onGenerateScript, children: genBusy ? "\u751F\u6210\u4E2D\u2026" : "\u751F\u6210\u672C\u96C6\u5267\u672C" })
        ] }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cs-film-scroll", children: /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-grid", style: { ["--cs-film-cols"]: n }, children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-lane-name", children: "\u955C\u53F7" }),
          shots.map((_, i) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cs-film-colhead", children: i + 1 }, `h${i}`)),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-lane-name", children: "\u5206\u955C\u56FE" }),
          shots.map((s, i) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            Cell,
            {
              state: frameState(s),
              url: s.imageUrl ?? null,
              kind: "image",
              caption: s.characters.join("\u3001") || "\u7A7A\u955C",
              onOpen: onOpenMedia
            },
            `f${i}`
          )),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-lane-name", children: "\u89C6\u9891\u6BB5" }),
          shots.map((s, i) => i === n - 1 ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cs-film-cell cs-film-cell-none", "aria-hidden": "true" }, `c${i}`) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(
            Cell,
            {
              state: clipState(s),
              url: s.videoUrl ?? null,
              kind: "video",
              caption: `${s.duration}s`,
              onOpen: onOpenMedia
            },
            `c${i}`
          )),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-lane-name", children: "\u53F0\u8BCD" }),
          shots.map((s, i) => /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cs-film-sub", title: s.subtitleText, children: s.subtitleText || /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-dim", children: "\u2014" }) }, `s${i}`))
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-foot", children: [
          /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("span", { className: "cs-film-note", children: [
            "\u5267\u8BBE\u5B9A\u4E0E\u5267\u672C\u5DF2\u7ECF\u80FD\u7528\uFF08\u8D70 DeepSeek\uFF0C\u8DDF\u751F\u6210\u5F15\u64CE\u65E0\u5173\uFF09\u3002",
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("b", { children: " \u51FA\u56FE\u4E0E\u51FA\u89C6\u9891\u8FD8\u6CA1\u63A5" }),
            " \u2014\u2014 \u753B\u5E03\u8FD9\u6761\u7EBF\u8DD1\u5728 ComfyUI \u4E0A\uFF0C \u7F51\u5173\u7684 ",
            /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("code", { children: "/comfy" }),
            " \u8DEF\u7531\u548C\u4E09\u4EFD\u5DE5\u4F5C\u6D41\uFF08\u5B9A\u5986\u56FE / \u5206\u955C\u56FE / \u89C6\u9891\u6BB5\uFF09\u8FD8\u6CA1\u5EFA\u3002"
          ] }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-grow" }),
          /* @__PURE__ */ (0, import_jsx_runtime8.jsx)(import_dsh_client_ui_primitives7.Button, { variant: "ghost", disabled: true, title: "ComfyUI \u6267\u884C\u94FE\u8DEF\u8FD8\u6CA1\u5EFA", children: "\u751F\u6210\u6574\u96C6" })
        ] })
      ] });
    }
    function Cell({ state, url, kind, caption, onOpen }) {
      return /* @__PURE__ */ (0, import_jsx_runtime8.jsxs)("div", { className: "cs-film-cell", "data-state": state, children: [
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("div", { className: "cs-film-thumb", onClick: () => {
          if (url) onOpen(url, kind);
        }, "data-clickable": Boolean(url), children: url ? kind === "image" ? /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("img", { src: url, alt: caption }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("video", { src: url, muted: true, playsInline: true, preload: "metadata" }) : /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-state", children: CELL_LABEL[state] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime8.jsx)("span", { className: "cs-film-cap", title: caption, children: caption })
      ] });
    }

    // src/client/PreviewPane.tsx
    var React8 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives8 = require("@deepseek-ai/dsh-client-ui-primitives");
    var import_jsx_runtime9 = require("react/jsx-runtime");
    var MEDIA_ROUTE = "/comic-studio/media";
    var mediaUrl = (absPath) => `${MEDIA_ROUTE}?p=${encodeURIComponent(absPath)}`;
    var playableUrl = (v) => /^(https?:|data:|blob:)/.test(v) ? v : mediaUrl(v);
    var STAGES = [
      { id: "images", label: "\u51FA\u56FE" },
      { id: "videos", label: "\u51FA\u7247" },
      { id: "bgm", label: "\u914D\u4E50" },
      { id: "draft", label: "\u8349\u7A3F" },
      { id: "mp4", label: "\u6210\u7247" },
      { id: "repair", label: "\u4FEE\u590D" }
    ];
    var RUN_TONE = {
      completed: "ok",
      running: "run",
      paused: "warn",
      cancelled: "",
      failed: "err"
    };
    var RUN_LABEL = {
      completed: "\u5DF2\u5B8C\u6210",
      running: "\u751F\u6210\u4E2D",
      paused: "\u5DF2\u6682\u505C",
      cancelled: "\u5DF2\u53D6\u6D88",
      failed: "\u5931\u8D25"
    };
    function PreviewPane({ story, storyState, inEpisode, run, api, reload, onCollapse, notify, openViewer, viewShot }) {
      const loading = inEpisode && storyState === "loading";
      const running = run?.status === "running";
      const progress = run?.data !== void 0 ? safeJson(run.data.run?.progress) : null;
      const runShots = run?.data?.shots ?? [];
      const portraits = progress?.portraits && typeof progress.portraits.total === "number" ? progress.portraits : null;
      const castPending = running && portraits !== null && portraits.done < portraits.total;
      const byIdx = /* @__PURE__ */ new Map();
      for (const s of story?.shots ?? []) byIdx.set(s.idx, s);
      if (running) for (const s of runShots) byIdx.set(s.idx, { ...byIdx.get(s.idx), ...s });
      const shots = [...byIdx.values()].sort((a, b) => a.idx - b.idx);
      const activeStage = running ? progress?.stage ?? "images" : run?.data?.run?.stage ?? null;
      const activeIndex = activeStage === null ? -1 : STAGES.findIndex((s) => s.id === activeStage);
      const stageState = (i) => {
        if (run?.status === "completed") return "done";
        if (activeIndex < 0) return void 0;
        if (i < activeIndex) return "done";
        if (i > activeIndex) return void 0;
        if (running) return "active";
        return run?.status === "failed" ? "error" : "done";
      };
      const finished = run !== null && run !== void 0 && !running;
      const deliverables = run?.data?.deliverables ?? [];
      const imageFailed = (s) => s.status === "failed" && !(s.imageUrl != null && s.imageUrl !== "");
      const segments = shots.slice(0, -1).map((from, i) => {
        const to = shots[i + 1];
        const videoUrl = from.videoUrl;
        const ready = videoUrl != null && videoUrl !== "";
        return {
          no: from.idx,
          from,
          to,
          videoUrl,
          state: ready ? "ready" : from.status === "failed" && !imageFailed(from) ? "failed" : "pending",
          error: from.error,
          shotId: from.id
        };
      });
      const readySegments = segments.filter((g) => g.state === "ready").length;
      const [copied, setCopied] = React8.useState(false);
      const [retrying, setRetrying] = React8.useState(null);
      const retry = async (shotId) => {
        setRetrying(shotId);
        try {
          const r = await api.shotRetry({ shotId });
          await reload();
          notify(r.keptImage ? "\u5DF2\u6807\u8BB0\u91CD\u51FA\u89C6\u9891\uFF0C\u8FD9\u4E00\u955C\u7684\u56FE\u4FDD\u7559" : "\u5DF2\u6807\u8BB0\u91CD\u505A\uFF0C\u4E0B\u6B21\u751F\u6210\u65F6\u8FDE\u56FE\u5E26\u7247\u91CD\u51FA\u8FD9\u4E00\u955C");
        } catch (e) {
          notify("\u91CD\u8BD5\u5931\u8D25\uFF1A" + String(e), true);
        } finally {
          setRetrying(null);
        }
      };
      return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("aside", { className: "cs-aside", children: [
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-aside-head", children: [
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-aside-title", children: "\u9884\u89C8\u4E0E\u8FDB\u5EA6" }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.Tooltip, { label: "\u6536\u8D77\u9884\u89C8\u680F", side: "bottom", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("button", { type: "button", className: "cs-iconbtn", onClick: onCollapse, "aria-label": "\u6536\u8D77\u9884\u89C8\u680F", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconPanelLeftOutline16, { size: 16 }) }) })
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-aside-scroll", "aria-busy": loading, children: [
          run !== null && run !== void 0 && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("section", { className: "cs-aside-sec", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-runcard", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-runcard-top", children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-tag", "data-tone": RUN_TONE[run.status] || void 0, children: RUN_LABEL[run.status] ?? String(run.status ?? "") }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-grow" }),
              running && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-card-note", children: "\u6BCF 2 \u79D2\u5237\u65B0" })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-stages", children: STAGES.map((stage, i) => /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-stage", "data-state": stageState(i), children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-stage-dot" }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-stage-label", children: stage.label })
            ] }, stage.id)) }),
            castPending && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-runcard-msg", children: [
              "\u6B63\u5728\u751F\u6210\u89D2\u8272\u5B9A\u5986\u56FE ",
              portraits.done,
              "/",
              portraits.total,
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("br", {}),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-card-note", children: "\u5B9A\u5986\u56FE\u662F\u5168\u5267\u5171\u7528\u7684\uFF0C\u53EA\u5728\u7B2C 1 \u96C6\u51FA\u4E00\u6B21\uFF1B\u51FA\u5B8C\u624D\u5F00\u59CB\u753B\u5206\u955C\u3002" })
            ] }),
            run.status === "failed" && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-runcard-msg", style: { color: "var(--dsw-alias-state-error-primary)" }, children: String(run.data?.run?.error ?? "\u672A\u77E5\u539F\u56E0") }),
            run.status === "paused" && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-runcard-msg", children: "\u5DF2\u505C\u5728\u5206\u955C\u8FB9\u754C\uFF0C\u70B9\u5E95\u90E8\u300C\u7EE7\u7EED\u751F\u6210\u300D\u53EF\u4ECE\u65AD\u70B9\u63A5\u7740\u8DD1\uFF0C\u5DF2\u5B8C\u6210\u7684\u5206\u955C\u4F1A\u81EA\u52A8\u8DF3\u8FC7\u3002" })
          ] }) }),
          /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("section", { className: "cs-aside-sec", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-aside-sec-title", children: [
              "\u5206\u955C\u753B\u9762",
              !loading && shots.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-grow" }),
              !loading && shots.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { style: { fontWeight: 400 }, children: [
                shots.filter((s) => s.imageUrl != null && s.imageUrl !== "").length,
                "/",
                shots.length
              ] })
            ] }),
            loading ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Skeleton, { shape: "cells", rows: 6, label: "\u6B63\u5728\u52A0\u8F7D\u5206\u955C\u753B\u9762" }) : shots.length === 0 ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-empty", children: [
              "\u9009\u4E00\u96C6\u5E76\u751F\u6210\u5267\u672C\u540E",
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("br", {}),
              "\u8FD9\u91CC\u4F1A\u9010\u5F20\u51FA\u73B0\u5206\u955C\u753B\u9762"
            ] }) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-cells", children: shots.map((s) => {
              const failed = imageFailed(s);
              const has = s.imageUrl != null && s.imageUrl !== "";
              const hasVideo = s.videoUrl != null && s.videoUrl !== "";
              const queued = !has && !failed && (s.retryCount ?? 0) > 0;
              return /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
                "div",
                {
                  className: "cs-cell",
                  "data-video": hasVideo || void 0,
                  "data-tone": failed ? "err" : queued ? "warn" : void 0,
                  title: failed ? String(s.error ?? "\u5931\u8D25") : s.subtitleText ?? "",
                  children: [
                    has ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
                      "button",
                      {
                        type: "button",
                        className: "cs-cell-open",
                        title: `\u770B\u5927\u56FE\uFF1A\u955C ${s.idx}`,
                        onClick: () => viewShot(s.idx, s.imageUrl),
                        children: [
                          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                            Img,
                            {
                              src: s.imageUrl,
                              alt: `\u955C${s.idx}`,
                              lazy: true,
                              fallback: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-cell-broken", children: "\u8FD9\u5F20\u56FE\u53D6\u4E0D\u5230\u4E86" })
                            }
                          ),
                          /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-eye", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(GlyphEye, { size: 18 }) })
                        ]
                      }
                    ) : null,
                    hasVideo && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "cs-cell-play",
                        title: `\u64AD\u653E\u7B2C ${s.idx} \u955C\u7684\u89C6\u9891\u6BB5`,
                        onClick: () => openViewer([{ kind: "video", src: playableUrl(s.videoUrl), title: `\u7B2C ${s.idx} \u6BB5\uFF08\u955C${s.idx} \u2192 \u955C${s.idx + 1}\uFF09`, caption: s.subtitleText }]),
                        children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconPlayOutline16, { size: 18 })
                      }
                    ),
                    !has && (running ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-cell-skel" }) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-cell-empty", "data-tone": queued ? "warn" : void 0, children: queued ? "\u5DF2\u6807\u8BB0\u91CD\u505A" : "\u5F85\u751F\u6210" })),
                    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-cell-idx", children: s.idx }),
                    has && !failed && (s.subtitleText ?? "") !== "" && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-cell-foot", children: s.subtitleText }),
                    failed && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                      "button",
                      {
                        type: "button",
                        className: "cs-cell-retry",
                        disabled: retrying === s.id,
                        title: "\u8FD9\u4E00\u955C\u7684\u56FE\u6CA1\u51FA\u6765\uFF0C\u4E0B\u6B21\u300C\u751F\u6210\u672C\u96C6\u300D\u65F6\u91CD\u51FA",
                        onClick: () => {
                          void retry(s.id);
                        },
                        children: retrying === s.id ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconRefreshOutline14, { size: 11, className: "cs-spin" }) : "\u91CD\u51FA\u8FD9\u5F20\u56FE"
                      }
                    )
                  ]
                },
                s.id ?? s.idx
              );
            }) })
          ] }),
          !loading && segments.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("section", { className: "cs-aside-sec", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-aside-sec-title", children: [
              "\u89C6\u9891\u6BB5",
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-grow" }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { style: { fontWeight: 400 }, children: [
                readySegments,
                "/",
                segments.length
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-segs", children: segments.map((g) => /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-seg-row", "data-tone": g.state === "failed" ? "err" : g.state === "ready" ? "ok" : void 0, children: [
              /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "cs-seg-pair", children: [
                g.from.imageUrl ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
                  "button",
                  {
                    type: "button",
                    className: "cs-seg-thumb",
                    title: `\u770B\u5927\u56FE\uFF1A\u955C ${g.no}\uFF08\u9996\u5E27\uFF09`,
                    onClick: () => viewShot(g.no, g.from.imageUrl),
                    children: [
                      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Img, { src: g.from.imageUrl, alt: "", lazy: true }),
                      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-eye", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(GlyphEye, { size: 11 }) })
                    ]
                  }
                ) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("i", {}),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-seg-arrow", children: "\u2192" }),
                g.to.imageUrl ? /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
                  "button",
                  {
                    type: "button",
                    className: "cs-seg-thumb",
                    title: `\u770B\u5927\u56FE\uFF1A\u955C ${g.no + 1}\uFF08\u5C3E\u5E27\uFF09`,
                    onClick: () => viewShot(g.no + 1, g.to.imageUrl),
                    children: [
                      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(Img, { src: g.to.imageUrl, alt: "", lazy: true }),
                      /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-eye", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(GlyphEye, { size: 11 }) })
                    ]
                  }
                ) : /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("i", {})
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "cs-seg-body", children: [
                /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "cs-seg-label", children: [
                  "\u7B2C ",
                  g.no,
                  " \u6BB5"
                ] }),
                /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("span", { className: "cs-seg-sub", children: [
                  "\u955C",
                  g.no,
                  " \u2192 \u955C",
                  g.no + 1
                ] })
              ] }),
              g.state === "ready" && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(
                "button",
                {
                  type: "button",
                  className: "cs-seg-btn",
                  title: `\u64AD\u653E\u7B2C ${g.no} \u6BB5`,
                  onClick: () => openViewer([{ kind: "video", src: playableUrl(g.videoUrl), title: `\u7B2C ${g.no} \u6BB5\uFF08\u955C${g.no} \u2192 \u955C${g.no + 1}\uFF09` }]),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconPlayOutline16, { size: 14 }),
                    "\u64AD\u653E"
                  ]
                }
              ),
              g.state === "failed" && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                "button",
                {
                  type: "button",
                  className: "cs-seg-btn cs-seg-btn-err",
                  disabled: retrying === g.shotId,
                  title: String(g.error ?? "\u51FA\u7247\u5931\u8D25") + "\n\u91CD\u51FA\u8FD9\u4E00\u6BB5\u7684\u89C6\u9891\uFF0C\u4E24\u7AEF\u7684\u56FE\u90FD\u4FDD\u7559",
                  onClick: () => {
                    void retry(g.shotId);
                  },
                  children: retrying === g.shotId ? /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconRefreshOutline14, { size: 12, className: "cs-spin" }) : /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(import_jsx_runtime9.Fragment, { children: [
                    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconRefreshOutline14, { size: 12 }),
                    "\u91CD\u51FA"
                  ] })
                }
              ),
              g.state === "pending" && /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("span", { className: "cs-tag", children: "\u5F85\u51FA\u7247" })
            ] }, g.shotId ?? g.no)) })
          ] }),
          !loading && finished && deliverables.length > 0 && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("section", { className: "cs-aside-sec", children: [
            /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-aside-sec-title", children: "\u4EA4\u4ED8\u7269" }),
            /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-deliver", children: [
              deliverables.map((d) => /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-deliver-row", children: /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-deliver-body", children: [
                d.kind === "draft" && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(import_jsx_runtime9.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-deliver-k", children: "\u526A\u6620\u8349\u7A3F" }),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("a", { className: "cs-deliver-v cs-link", href: d.value, target: "_blank", rel: "noreferrer", children: d.value }),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-card-note", style: { marginTop: 4 }, children: "\u7C98\u8D34\u8FDB\u300C\u526A\u6620\u5C0F\u52A9\u624B\u300D\u5BFC\u5165\u3002" })
                ] }),
                d.kind === "mp4" && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(import_jsx_runtime9.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-deliver-k", children: "\u6210\u7247 MP4" }),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("video", { className: "cs-deliver-video", src: mediaUrl(d.value), controls: true, preload: "metadata", children: "\u8FD9\u4E2A\u6D4F\u89C8\u5668\u653E\u4E0D\u4E86\u8FD9\u6BB5\u6210\u7247\uFF0C\u53EF\u590D\u5236\u4E0B\u9762\u7684\u8DEF\u5F84\u672C\u5730\u6253\u5F00\u3002" }),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)("div", { className: "cs-deliver-actions", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                      import_dsh_client_ui_primitives8.Button,
                      {
                        size: "sm",
                        variant: "outline",
                        icon: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconPlayOutline16, { size: 14 }),
                        onClick: () => openViewer([{ kind: "video", src: mediaUrl(d.value), title: "\u6210\u7247 MP4", caption: d.value }]),
                        children: "\u653E\u5927\u770B"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(
                      import_dsh_client_ui_primitives8.Button,
                      {
                        size: "sm",
                        variant: "ghost",
                        icon: /* @__PURE__ */ (0, import_jsx_runtime9.jsx)(import_dsh_client_ui_primitives8.IconCopyOutline16, { size: 14 }),
                        onClick: () => {
                          void (0, import_dsh_client_ui_primitives8.writeClipboard)(d.value);
                          setCopied(true);
                          setTimeout(() => setCopied(false), 1500);
                        },
                        children: copied ? "\u5DF2\u590D\u5236" : "\u590D\u5236\u8DEF\u5F84"
                      }
                    )
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-deliver-v", children: d.value })
                ] }),
                d.kind === "bgm" && /* @__PURE__ */ (0, import_jsx_runtime9.jsxs)(import_jsx_runtime9.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-deliver-k", children: "\u80CC\u666F\u97F3\u4E50" }),
                  /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("a", { className: "cs-deliver-v cs-link", href: d.value, target: "_blank", rel: "noreferrer", children: "\u76F4\u94FE" })
                ] })
              ] }) }, d.id)),
              /* @__PURE__ */ (0, import_jsx_runtime9.jsx)("div", { className: "cs-card-note", children: "\u8349\u7A3F\u5BFC\u5165\u526A\u6620\u540E\u82E5 BGM \u635F\u574F\uFF0C\u5E73\u53F0\u5DF2\u81EA\u52A8\u6267\u884C\u672C\u5730\u8986\u76D6\u4FEE\u590D\uFF08\u8349\u7A3F\u76EE\u5F55\u5B58\u5728\u65F6\uFF09\u3002" })
            ] })
          ] })
        ] })
      ] });
    }
    function safeJson(s) {
      if (s === void 0 || s === "") return null;
      try {
        return JSON.parse(s);
      } catch {
        return null;
      }
    }

    // src/client/ModeSwitch.tsx
    var React9 = __toESM(require("react"), 1);

    // src/client/studioMode.ts
    var KEY = "dsh-comic-studio.open";
    function load() {
      try {
        return window.localStorage.getItem(KEY) === "1";
      } catch {
        return false;
      }
    }
    function persist(v) {
      try {
        window.localStorage.setItem(KEY, v ? "1" : "0");
      } catch {
      }
    }
    var open = load();
    var listeners = /* @__PURE__ */ new Set();
    function set(v) {
      if (open === v) return;
      open = v;
      persist(v);
      for (const l of listeners) l();
    }
    var studioMode = {
      isOpen: () => open,
      set,
      toggle: () => set(!open),
      open: () => set(true),
      close: () => set(false),
      subscribe: (l) => {
        listeners.add(l);
        return () => {
          listeners.delete(l);
        };
      }
    };

    // src/client/ModeSwitch.tsx
    var import_jsx_runtime10 = require("react/jsx-runtime");
    function useStudioOpen() {
      return React9.useSyncExternalStore(studioMode.subscribe, studioMode.isOpen, () => false);
    }
    function ModeSwitch({ floating = false }) {
      const open2 = useStudioOpen();
      return /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
        "div",
        {
          className: floating ? "cs-seg cs-seg-float" : "cs-seg",
          role: "group",
          "aria-label": "\u5DE5\u4F5C\u6A21\u5F0F",
          children: [
            /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
              "button",
              {
                type: "button",
                className: "cs-seg-btn",
                "data-on": !open2,
                "aria-pressed": !open2,
                title: open2 ? "\u56DE\u5230\u5BF9\u8BDD" : "\u5F53\u524D\uFF1A\u5BF9\u8BDD\u6A21\u5F0F",
                onClick: () => studioMode.close(),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(GlyphChat, {}),
                  "\u5BF9\u8BDD"
                ]
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime10.jsxs)(
              "button",
              {
                type: "button",
                className: "cs-seg-btn",
                "data-on": open2,
                "aria-pressed": open2,
                title: open2 ? "\u5F53\u524D\uFF1A\u77ED\u5267\u5DE5\u573A" : "\u6253\u5F00\u77ED\u5267\u5DE5\u573A",
                onClick: () => studioMode.open(),
                children: [
                  /* @__PURE__ */ (0, import_jsx_runtime10.jsx)(GlyphClapper, {}),
                  "\u77ED\u5267\u5DE5\u573A"
                ]
              }
            )
          ]
        }
      );
    }

    // src/client/AutopilotDialog.tsx
    var React10 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives9 = require("@deepseek-ai/dsh-client-ui-primitives");
    var import_jsx_runtime11 = require("react/jsx-runtime");
    var MIN_PER_SCRIPT = 1.5;
    var MIN_PER_MEDIA = 15;
    function humanMinutes(m) {
      if (m < 60) return `\u7EA6 ${Math.round(m)} \u5206\u949F`;
      const h = Math.floor(m / 60);
      const rest = Math.round(m - h * 60);
      return rest === 0 ? `\u7EA6 ${h} \u5C0F\u65F6` : `\u7EA6 ${h} \u5C0F\u65F6 ${rest} \u5206\u949F`;
    }
    function AutopilotDialog({ open: open2, episodes, canMakeFilm, filmBlockedReason, onClose, onStart }) {
      const have = episodes.length;
      const [targetCount, setTargetCount] = React10.useState(have);
      const [scope, setScope] = React10.useState("full");
      const [overwriteScript, setOverwriteScript] = React10.useState(false);
      const wasOpen = React10.useRef(false);
      React10.useEffect(() => {
        if (!open2) {
          wasOpen.current = false;
          return;
        }
        if (wasOpen.current) return;
        wasOpen.current = true;
        setTargetCount(Math.max(1, have));
        setOverwriteScript(false);
        setScope(canMakeFilm ? "full" : "script");
      }, [open2, have, canMakeFilm]);
      const target = Math.max(1, Math.floor(targetCount) || 1);
      const created = Math.max(0, target - have);
      const willWrite = [];
      const willFilm = [];
      for (const e of episodes) {
        if (e.idx > target) continue;
        const write = overwriteScript || e.shotCount === 0;
        if (write) willWrite.push(e.idx);
        if (scope === "full" && (write || !e.hasFilm)) willFilm.push(e.idx);
      }
      for (let i = have + 1; i <= target; i++) {
        willWrite.push(i);
        if (scope === "full") willFilm.push(i);
      }
      willWrite.sort((a, b) => a - b);
      willFilm.sort((a, b) => a - b);
      const nothing = willWrite.length === 0 && willFilm.length === 0;
      const eta = humanMinutes(willWrite.length * MIN_PER_SCRIPT + willFilm.length * MIN_PER_MEDIA);
      return /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
        import_dsh_client_ui_primitives9.Modal,
        {
          open: open2,
          onClose,
          title: "\u4E00\u952E\u6210\u7247",
          closeLabel: "\u5173\u95ED",
          description: "\u6309\u96C6\u53F7\u987A\u5E8F\u8DD1\uFF1A\u6BCF\u4E00\u96C6\u90FD\u63A5\u7740\u524D\u4E00\u96C6\u7684\u5267\u60C5\u5199\uFF0C\u4EBA\u7269\u7528\u540C\u4E00\u6279\u5B9A\u5986\u56FE\u3002\u4E2D\u9014\u968F\u65F6\u53EF\u4EE5\u6682\u505C\u6216\u505C\u6B62\uFF0C\u5DF2\u5B8C\u6210\u7684\u90FD\u4FDD\u7559\u3002",
          footer: /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(import_dsh_client_ui_primitives9.Button, { variant: "ghost", onClick: onClose, children: "\u53D6\u6D88" }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(import_dsh_client_ui_primitives9.Button, { variant: "primary", disabled: nothing, onClick: () => onStart({ targetCount: target, scope, overwriteScript }), children: scope === "full" ? `\u5F00\u59CB\u8DD1 ${willFilm.length} \u96C6` : `\u5F00\u59CB\u5199 ${willWrite.length} \u96C6` })
          ] }),
          children: /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cs-batch", children: [
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cs-scope", children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("button", { type: "button", className: "cs-scope-card", "data-on": scope === "script", onClick: () => setScope("script"), children: [
                /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cs-scope-title", children: "\u53EA\u5199\u5267\u672C" }),
                /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cs-scope-note", children: "\u628A\u6BCF\u4E00\u96C6\u7684\u5206\u955C\u5199\u51FA\u6765\u5C31\u505C\u3002\u5FEB\uFF0C\u51E0\u4E4E\u4E0D\u82B1\u51FA\u56FE\u51FA\u7247\u7684\u989D\u5EA6\u3002" })
              ] }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(
                "button",
                {
                  type: "button",
                  className: "cs-scope-card",
                  "data-on": scope === "full",
                  disabled: !canMakeFilm,
                  title: canMakeFilm ? void 0 : filmBlockedReason ?? void 0,
                  onClick: () => setScope("full"),
                  children: [
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cs-scope-title", children: "\u4E00\u6761\u9F99 \xB7 \u76F4\u63A5\u51FA\u6210\u7247" }),
                    /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cs-scope-note", children: canMakeFilm ? "\u5267\u672C \u2192 \u5B9A\u5986\u56FE \u2192 \u5206\u955C\u56FE \u2192 \u89C6\u9891\u6BB5 \u2192 BGM \u2192 \u6210\u7247\uFF0C\u4E00\u96C6\u4E00\u96C6\u8DD1\u5B8C\u3002" : filmBlockedReason ?? "\u7F3A\u5C11\u51FA\u7247\u4F9D\u8D56" })
                  ]
                }
              )
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "cs-batch-row", children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cs-batch-label", children: "\u8DD1\u5230\u7B2C" }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)(
                "input",
                {
                  className: "cs-in cs-in-num",
                  type: "number",
                  min: 1,
                  max: 99,
                  value: targetCount,
                  onChange: (e) => setTargetCount(Number(e.target.value))
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cs-batch-label", children: "\u96C6" }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("span", { className: "cs-card-note", children: created > 0 ? `\u4F1A\u65B0\u5EFA ${created} \u96C6` : `\u5F53\u524D\u5171 ${have} \u96C6` })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("label", { className: "cs-batch-check", children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("input", { type: "checkbox", checked: overwriteScript, onChange: (e) => setOverwriteScript(e.target.checked) }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { children: [
                "\u91CD\u5199\u5DF2\u6709\u5267\u672C\u7684\u96C6",
                /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("span", { className: "cs-card-note", children: [
                  " \xB7 \u4F1A\u8986\u76D6\u8FD9\u4E9B\u96C6\u7684\u5206\u955C\u4E0E\u5DF2\u586B\u63D0\u793A\u8BCD",
                  scope === "full" ? "\uFF0C\u5E76\u91CD\u51FA\u8FD9\u4E9B\u96C6\u7684\u56FE\u4E0E\u7247" : ""
                ] })
              ] })
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { className: "cs-batch-summary", "data-empty": nothing, children: nothing ? "\u8FD9\u4E9B\u96C6\u8BE5\u505A\u7684\u90FD\u505A\u5B8C\u4E86\u3002\u60F3\u91CD\u6765\u7684\u8BDD\uFF0C\u52FE\u4E0A\u300C\u91CD\u5199\u5DF2\u6709\u5267\u672C\u7684\u96C6\u300D\u3002" : /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)(import_jsx_runtime11.Fragment, { children: [
              /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { children: willWrite.length > 0 ? `\u5199\u5267\u672C ${willWrite.length} \u96C6\uFF1A\u7B2C ${willWrite.join("\u3001")} \u96C6` : "\u5267\u672C\u90FD\u9F50\u4E86\uFF0C\u4E0D\u91CD\u5199" }),
              scope === "full" && /* @__PURE__ */ (0, import_jsx_runtime11.jsx)("div", { children: willFilm.length > 0 ? `\u51FA\u7247 ${willFilm.length} \u96C6\uFF1A\u7B2C ${willFilm.join("\u3001")} \u96C6` : "\u6210\u7247\u90FD\u9F50\u4E86\uFF0C\u4E0D\u91CD\u51FA" }),
              /* @__PURE__ */ (0, import_jsx_runtime11.jsxs)("div", { className: "cs-card-note", children: [
                "\u9884\u8BA1",
                eta,
                scope === "full" ? "\uFF08\u7C97\u4F30\uFF0C\u51FA\u7247\u8FD9\u4E00\u6B65\u53D6\u51B3\u4E8E\u955C\u5934\u6570\u548C\u6392\u961F\u60C5\u51B5\uFF09\xB7 \u51FA\u56FE\u4E0E\u51FA\u7247\u6309\u91CF\u8BA1\u8D39" : "\uFF08\u7C97\u4F30\uFF09"
              ] })
            ] }) })
          ] })
        }
      );
    }

    // src/client/MediaViewer.tsx
    var React11 = __toESM(require("react"), 1);
    var import_dsh_client_ui_primitives10 = require("@deepseek-ai/dsh-client-ui-primitives");
    var import_jsx_runtime12 = require("react/jsx-runtime");
    function MediaViewer({ request, onClose, onIndex }) {
      const total = request?.items.length ?? 0;
      const index = request?.index ?? 0;
      const item = request?.items[index];
      const [media, setMedia] = React11.useState("loading");
      React11.useEffect(() => {
        setMedia("loading");
      }, [item?.src]);
      React11.useEffect(() => {
        if (request === null || total <= 1) return;
        const onKey = (e) => {
          if (e.key === "ArrowLeft") {
            e.preventDefault();
            onIndex((index - 1 + total) % total);
          }
          if (e.key === "ArrowRight") {
            e.preventDefault();
            onIndex((index + 1) % total);
          }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
      }, [request, index, total, onIndex]);
      if (request === null || item === void 0) return null;
      return /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
        import_dsh_client_ui_primitives10.Modal,
        {
          open: true,
          onClose,
          title: item.title,
          closeLabel: "\u5173\u95ED",
          className: "cs-viewer-dialog",
          footer: total > 1 ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "cs-viewer-nav", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "button",
              {
                type: "button",
                className: "cs-iconbtn",
                "aria-label": "\u4E0A\u4E00\u5F20",
                onClick: () => onIndex((index - 1 + total) % total),
                children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(import_dsh_client_ui_primitives10.IconChevronLeftOutline14, { size: 16 })
              }
            ),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("span", { className: "cs-viewer-count", children: [
              index + 1,
              " / ",
              total
            ] }),
            /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
              "button",
              {
                type: "button",
                className: "cs-iconbtn",
                "aria-label": "\u4E0B\u4E00\u5F20",
                onClick: () => onIndex((index + 1) % total),
                children: /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(import_dsh_client_ui_primitives10.IconChevronRightOutline14, { size: 16 })
              }
            )
          ] }) : void 0,
          children: /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "cs-viewer", children: [
            /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)("div", { className: "cs-viewer-stage", children: [
              item.kind === "video" ? /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
                "video",
                {
                  src: item.src,
                  controls: true,
                  autoPlay: true,
                  preload: "metadata",
                  onLoadedMetadata: () => setMedia("ready"),
                  onError: () => setMedia("error")
                },
                item.src
              ) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(
                "img",
                {
                  src: item.src,
                  alt: item.title,
                  onLoad: () => setMedia("ready"),
                  onError: () => setMedia("error")
                },
                item.src
              ),
              media !== "ready" && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "cs-viewer-busy", role: "status", children: media === "loading" ? /* @__PURE__ */ (0, import_jsx_runtime12.jsxs)(import_jsx_runtime12.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(Spinner, { size: 20 }),
                item.kind === "video" ? "\u6B63\u5728\u8F7D\u5165\u8FD9\u4E00\u6BB5\u2026" : "\u6B63\u5728\u8F7D\u5165\u5927\u56FE\u2026"
              ] }) : /* @__PURE__ */ (0, import_jsx_runtime12.jsx)(import_jsx_runtime12.Fragment, { children: item.kind === "video" ? "\u8FD9\u4E00\u6BB5\u53D6\u4E0D\u5230\u4E86" : "\u8FD9\u5F20\u56FE\u53D6\u4E0D\u5230\u4E86" }) })
            ] }),
            item.caption !== void 0 && item.caption !== "" && /* @__PURE__ */ (0, import_jsx_runtime12.jsx)("div", { className: "cs-viewer-caption", children: item.caption })
          ] })
        }
      );
    }

    // src/client/seriesDraft.ts
    var React12 = __toESM(require("react"), 1);
    function seedOf2(series) {
      return [
        series?.project?.id ?? "",
        series?.project?.updatedAt ?? 0,
        series?.characters?.length ?? 0
      ].join(":");
    }
    function normalizeCast(series) {
      return (series?.characters ?? []).map((c) => ({
        id: c.id,
        name: c.name ?? "",
        appearance: c.appearance ?? "",
        refUrl: c.refUrl,
        status: c.status
      }));
    }
    function fingerprint2(title, synopsis, stylePrefix, cast) {
      return JSON.stringify([title, synopsis, stylePrefix, cast.map((c) => [c.name, c.appearance])]);
    }
    function useSeriesDraft(series) {
      const key = seedOf2(series);
      const [seed, setSeed] = React12.useState(key);
      const [title, setTitle] = React12.useState(series?.project?.title ?? "");
      const [synopsis, setSynopsis] = React12.useState(series?.project?.synopsis ?? "");
      const [stylePrefix, setStylePrefix] = React12.useState(series?.project?.stylePrefix ?? "");
      const [cast, setCast] = React12.useState(() => normalizeCast(series));
      const [baseline, setBaseline] = React12.useState(() => fingerprint2(series?.project?.title ?? "", series?.project?.synopsis ?? "", series?.project?.stylePrefix ?? "", normalizeCast(series)));
      if (seed !== key) {
        const nextCast = normalizeCast(series);
        setSeed(key);
        setTitle(series?.project?.title ?? "");
        setSynopsis(series?.project?.synopsis ?? "");
        setStylePrefix(series?.project?.stylePrefix ?? "");
        setCast(nextCast);
        setBaseline(fingerprint2(series?.project?.title ?? "", series?.project?.synopsis ?? "", series?.project?.stylePrefix ?? "", nextCast));
      }
      const current = fingerprint2(title, synopsis, stylePrefix, cast);
      return {
        title,
        setTitle,
        synopsis,
        setSynopsis,
        stylePrefix,
        setStylePrefix,
        cast,
        renameMember(index, name2) {
          setCast((cs) => cs.map((c, i) => i === index ? { ...c, name: name2 } : c));
        },
        setAppearance(index, appearance) {
          setCast((cs) => cs.map((c, i) => i === index ? { ...c, appearance } : c));
        },
        addMember() {
          setCast((cs) => [...cs, { name: "", appearance: "" }]);
        },
        removeMember(index) {
          setCast((cs) => cs.filter((_, i) => i !== index));
        },
        dirty: current !== baseline,
        validate() {
          const names = cast.map((c) => c.name.trim());
          if (names.some((n) => n === "")) return "\u89D2\u8272\u540D\u4E0D\u80FD\u4E3A\u7A7A";
          if (new Set(names).size !== names.length) return "\u89D2\u8272\u540D\u4E0D\u80FD\u91CD\u590D";
          return null;
        },
        payload() {
          return {
            title,
            synopsis,
            stylePrefix,
            characters: cast.map((c) => ({ name: c.name.trim(), appearance: c.appearance }))
          };
        },
        markSaved() {
          setBaseline(current);
        }
      };
    }

    // src/client/StudioView.tsx
    var import_jsx_runtime13 = require("react/jsx-runtime");
    var ASIDE_WIDTH = "352px";
    function StudioView({ api }) {
      const [projects, setProjects] = React13.useState([]);
      const [projectsState, setProjectsState] = React13.useState("loading");
      const [seriesState, setSeriesState] = React13.useState("loading");
      const [storyState, setStoryState] = React13.useState("loading");
      const [addBusy, setAddBusy] = React13.useState(false);
      const [projectId, setProjectId] = React13.useState(null);
      const [episodeId, setEpisodeId] = React13.useState(null);
      const [sentence, setSentence] = React13.useState("");
      const [genBusy, setGenBusy] = React13.useState(false);
      const [saveBusy, setSaveBusy] = React13.useState(false);
      const [series, setSeries] = React13.useState(null);
      const [story, setStory] = React13.useState(null);
      const [run, setRun] = React13.useState(null);
      const [log, setLog] = React13.useState("");
      const [asideOpen, setAsideOpen] = React13.useState(true);
      const [confirm, setConfirm] = React13.useState(null);
      const [autoOpen, setAutoOpen] = React13.useState(false);
      const [auto, setAuto] = React13.useState(null);
      const [viewer, setViewer] = React13.useState(null);
      const openViewer = React13.useCallback((items, index = 0) => {
        if (items.length > 0) setViewer({ items, index });
      }, []);
      const { notify, node: toastNode } = useToast();
      const seriesDraft = useSeriesDraft(series);
      const draft = useScriptDraft(story);
      const refreshProjects = React13.useCallback(async () => {
        try {
          setProjects(await api.projectList());
          setProjectsState("ready");
        } catch (e) {
          setProjectsState("error");
          notify("\u9879\u76EE\u5217\u8868\u52A0\u8F7D\u5931\u8D25\uFF1A" + String(e), true);
        }
      }, [api, notify]);
      React13.useEffect(() => {
        void refreshProjects();
      }, [refreshProjects]);
      const retryProjects = React13.useCallback(() => {
        setProjectsState("loading");
        void refreshProjects();
      }, [refreshProjects]);
      const [env, setEnv] = React13.useState(null);
      React13.useEffect(() => {
        void api.envStatus().then(setEnv).catch(() => setEnv({ arkKey: true, ffmpeg: true }));
      }, [api]);
      const seriesSeq = React13.useRef(0);
      const loadSeries = React13.useCallback(async (pid) => {
        const seq = ++seriesSeq.current;
        setSeriesState("loading");
        try {
          const data = await api.projectGet({ id: pid });
          if (seq !== seriesSeq.current) return;
          setSeries(data);
          setSeriesState("ready");
        } catch (e) {
          if (seq !== seriesSeq.current) return;
          setSeriesState("error");
          notify("\u5267\u8BBE\u5B9A\u52A0\u8F7D\u5931\u8D25\uFF1A" + String(e), true);
        }
      }, [api, notify]);
      const [autoState, setAutoState] = React13.useState("loading");
      React13.useEffect(() => {
        if (projectId === null) {
          setAuto(null);
          setAutoState("ready");
          return;
        }
        let alive = true;
        setAutoState("loading");
        void api.autopilotStatus({ projectId }).then((st) => {
          if (alive) {
            setAuto(st);
            setAutoState("ready");
          }
        }).catch(() => {
          if (alive) {
            setAuto(null);
            setAutoState("ready");
          }
        });
        return () => {
          alive = false;
        };
      }, [api, projectId]);
      const autoRunning = auto !== null && auto.status === "running";
      React13.useEffect(() => {
        if (!autoRunning || projectId === null) return;
        let lastStep = -1;
        const t = setInterval(async () => {
          try {
            const st = await api.autopilotStatus({ projectId });
            if (st === null) {
              setAuto(null);
              return;
            }
            if (st.status !== "running") {
              clearInterval(t);
              await loadSeries(projectId);
              await refreshProjects();
              setAuto(st);
              const msg = autopilotEndMessage(st);
              setLog(msg);
              notify(msg, st.status === "failed");
              return;
            }
            setAuto(st);
            if (st.phase === "media" && st.currentRunId !== null) {
              const filming = st.episodes.find((e) => e.idx === st.currentIdx);
              if (filming !== void 0 && filming.id === episodeId) {
                setRun((prev) => prev?.id === st.currentRunId ? prev : { id: st.currentRunId, status: "running" });
              }
            }
            const step = st.scriptDone + st.mediaDone;
            if (step !== lastStep) {
              lastStep = step;
              void loadSeries(projectId);
              void refreshProjects();
            }
          } catch {
          }
        }, 2500);
        return () => clearInterval(t);
      }, [autoRunning, projectId, episodeId, api, loadSeries, refreshProjects, notify]);
      const loadSeq = React13.useRef(0);
      const loadEpisode = React13.useCallback(async (epId, keepRun = false) => {
        const seq = ++loadSeq.current;
        if (!keepRun) setStoryState("loading");
        let data;
        try {
          data = await api.episodeStoryboardGet({ episodeId: epId });
        } catch (e) {
          if (seq !== loadSeq.current) return;
          if (!keepRun) setStoryState("error");
          notify("\u672C\u96C6\u5206\u955C\u52A0\u8F7D\u5931\u8D25\uFF1A" + String(e), true);
          return;
        }
        if (seq !== loadSeq.current) return;
        setStory(data);
        setStoryState("ready");
        if (keepRun) return;
        const latest = data.latestRun;
        if (!latest) {
          setRun(null);
          return;
        }
        setRun({ id: latest.id, status: latest.status });
        if (latest.status === "running") return;
        void api.runStatus({ runId: latest.id }).then((s) => {
          if (seq !== loadSeq.current) return;
          setRun({ id: latest.id, status: s.run.status, data: s });
        }).catch(() => {
        });
      }, [api, notify]);
      React13.useEffect(() => {
        if (!run || run.status !== "running") return;
        const MAX_CONSECUTIVE_ERRORS = 5;
        let errors = 0;
        const t = setInterval(async () => {
          try {
            const s = await api.runStatus({ runId: run.id });
            errors = 0;
            setRun({ id: run.id, status: s.run.status, data: s });
            if (["completed", "failed", "cancelled", "paused"].includes(s.run.status)) {
              clearInterval(t);
              if (episodeId) void loadEpisode(episodeId, true);
              const done = s.run.status === "completed";
              const msg = done ? "\u672C\u96C6\u751F\u6210\u5B8C\u6210\uFF0C\u4EA4\u4ED8\u7269\u89C1\u53F3\u680F" : s.run.status === "paused" ? "\u5DF2\u6682\u505C\uFF0C\u53EF\u70B9\u300C\u7EE7\u7EED\u751F\u6210\u300D\u63A5\u7740\u8DD1" : s.run.status === "cancelled" ? "\u5DF2\u53D6\u6D88" : "\u751F\u6210\u5931\u8D25\uFF1A" + (s.run?.error ?? "\u672A\u77E5\u539F\u56E0");
              setLog(msg);
              notify(msg, !done && s.run.status !== "paused" && s.run.status !== "cancelled");
            }
          } catch (e) {
            errors += 1;
            if (errors >= MAX_CONSECUTIVE_ERRORS) {
              clearInterval(t);
              setLog(`\u72B6\u6001\u67E5\u8BE2\u8FDE\u7EED\u5931\u8D25 ${errors} \u6B21\uFF0C\u5DF2\u505C\u6B62\u8F6E\u8BE2\uFF1A` + String(e));
            }
          }
        }, 2e3);
        return () => clearInterval(t);
      }, [run?.id, run?.status, episodeId, api, loadEpisode, notify]);
      const running = run?.status === "running";
      const paused = run?.status === "paused";
      const autoPaused = auto !== null && auto.status === "paused";
      const locked = running || genBusy || autoRunning;
      const seriesReady = series !== null && series.project?.id === projectId;
      const storyReady = story !== null && story.episode?.id === episodeId;
      const cast = seriesReady ? series.characters : storyReady ? story.characters : [];
      const shotImages = React13.useMemo(() => {
        return (storyReady ? story.shots : []).filter((s) => s.imageUrl != null && s.imageUrl !== "").map((s) => ({ kind: "image", src: s.imageUrl, title: `\u955C ${s.idx}`, caption: s.subtitleText }));
      }, [storyReady, story]);
      const viewShot = React13.useCallback((idx, fallbackSrc) => {
        const at = shotImages.findIndex((it) => it.title === `\u955C ${idx}`);
        if (at >= 0) {
          openViewer(shotImages, at);
          return;
        }
        if (fallbackSrc !== void 0) openViewer([{ kind: "image", src: fallbackSrc, title: `\u955C ${idx}` }], 0);
      }, [shotImages, openViewer]);
      const liveById = React13.useMemo(() => {
        const m = /* @__PURE__ */ new Map();
        const put = (s) => m.set(s.id, { status: s.status, error: s.error, imageUrl: s.imageUrl, videoUrl: s.videoUrl });
        for (const s of storyReady ? story.shots : []) put(s);
        if (run?.status === "running") for (const s of run?.data?.shots ?? []) put(s);
        return m;
      }, [storyReady, story, run]);
      const castLive = React13.useMemo(() => {
        const m = /* @__PURE__ */ new Map();
        for (const c of seriesReady ? series.characters : []) {
          m.set(c.name, { status: c.status, error: c.error, refUrl: c.refUrl });
        }
        return m;
      }, [seriesReady, series]);
      const stylePrefix = seriesReady ? series.project.stylePrefix : storyReady ? story.project.stylePrefix : "";
      const seriesEpisodes = seriesReady ? series.episodes : [];
      const selectedProject = projects.find((p) => p.id === projectId) ?? null;
      const selectedEpisode = (selectedProject?.episodes ?? []).find((e) => e.id === episodeId) ?? null;
      const openProject = React13.useCallback((pid) => {
        setProjectId(pid);
        setEpisodeId(null);
        setStory(null);
        setRun(null);
        setLog("");
        setSentence("");
        setStoryState("loading");
        void loadSeries(pid);
      }, [loadSeries]);
      const openEpisode = React13.useCallback((pid, epId) => {
        setProjectId(pid);
        setEpisodeId(epId);
        setLog("");
        setSentence("");
        const same = epId === episodeId;
        if (!same) {
          setStory(null);
          setRun(null);
        }
        void loadEpisode(epId, same);
        if (series?.project?.id !== pid) void loadSeries(pid);
      }, [loadEpisode, loadSeries, series, episodeId]);
      const doGenerateBible = React13.useCallback(async () => {
        if (projectId === null) return;
        const text = sentence.trim();
        if (text === "") {
          notify("\u5148\u5199\u4E00\u53E5\u8BDD\u6897\u6982", true);
          return;
        }
        setGenBusy(true);
        setLog("\u6B63\u5728\u7ACB\u9879\uFF1A\u5199\u5267\u540D\u3001\u5168\u5267\u4E3B\u7EBF\u4E0E\u89D2\u8272\u73ED\u5E95\u2026");
        try {
          const r = await api.projectBibleGenerate({ projectId, oneSentence: text });
          if (!r.ok) {
            setLog("\u7ACB\u9879\u5931\u8D25\uFF1A" + r.error);
            notify("\u7ACB\u9879\u5931\u8D25\uFF1A" + r.error, true);
            return;
          }
          await loadSeries(projectId);
          await refreshProjects();
          setLog("\u5267\u8BBE\u5B9A\u5DF2\u751F\u6210\uFF0C\u53EF\u4EE5\u5F00\u59CB\u5199\u7B2C 1 \u96C6\u4E86");
          notify("\u5267\u8BBE\u5B9A\u5DF2\u751F\u6210");
        } catch (e) {
          setLog("\u7ACB\u9879\u5931\u8D25\uFF1A" + String(e));
          notify("\u7ACB\u9879\u5931\u8D25\uFF1A" + String(e), true);
        } finally {
          setGenBusy(false);
        }
      }, [api, projectId, sentence, loadSeries, refreshProjects, notify]);
      const requestGenerateBible = () => {
        if (sentence.trim() === "") {
          notify("\u5148\u5199\u4E00\u53E5\u8BDD\u6897\u6982", true);
          return;
        }
        if (seriesDraft.cast.length === 0) {
          void doGenerateBible();
          return;
        }
        setConfirm({
          title: "\u91CD\u65B0\u751F\u6210\u5267\u8BBE\u5B9A\uFF1F",
          description: "\u5267\u540D\u3001\u5168\u5267\u4E3B\u7EBF\u4E0E\u98CE\u683C\u8BCD\u4F1A\u88AB\u8986\u76D6\uFF1B\u73ED\u5E95\u6309\u540D\u5B57\u5BF9\u9F50\u2014\u2014\u540C\u540D\u89D2\u8272\u4FDD\u7559\u5DF2\u6709\u5B9A\u5986\u56FE\uFF0C\u65B0\u5267\u672C\u91CC\u6CA1\u6709\u7684\u89D2\u8272\u4F1A\u88AB\u79FB\u9664\u3002\u5DF2\u5199\u597D\u7684\u5404\u96C6\u5206\u955C\u4E0D\u53D7\u5F71\u54CD\u3002",
          confirmLabel: "\u8986\u76D6\u5E76\u91CD\u65B0\u751F\u6210",
          danger: true,
          onConfirm: doGenerateBible
        });
      };
      const doSaveSeries = React13.useCallback(async () => {
        if (projectId === null || saveBusy || !seriesReady) return;
        const bad = seriesDraft.validate();
        if (bad !== null) {
          notify(bad, true);
          return;
        }
        setSaveBusy(true);
        try {
          await api.projectSave({ id: projectId, ...seriesDraft.payload() });
          seriesDraft.markSaved();
          await loadSeries(projectId);
          await refreshProjects();
          setLog("\u5267\u8BBE\u5B9A\u5DF2\u4FDD\u5B58");
          notify("\u5267\u8BBE\u5B9A\u5DF2\u4FDD\u5B58");
        } catch (e) {
          notify("\u4FDD\u5B58\u5931\u8D25\uFF1A" + String(e), true);
        } finally {
          setSaveBusy(false);
        }
      }, [api, projectId, seriesDraft, seriesReady, saveBusy, loadSeries, refreshProjects, notify]);
      const startAutopilot = async (plan) => {
        if (projectId === null) return;
        setAutoOpen(false);
        setLog(plan.scope === "full" ? "\u4E00\u6761\u9F99\u5DF2\u542F\u52A8\uFF1A\u6309\u96C6\u53F7\u987A\u5E8F\u5199\u5267\u672C\uFF0C\u518D\u9010\u96C6\u51FA\u7247\u2026" : "\u6279\u91CF\u5199\u4F5C\u5DF2\u542F\u52A8\uFF0C\u6309\u96C6\u53F7\u987A\u5E8F\u5199\u2026");
        try {
          const st = await api.autopilotStart({ projectId, ...plan });
          setAuto(st);
          await refreshProjects();
          await loadSeries(projectId);
          if (st.status !== "running") {
            const msg = autopilotEndMessage(st);
            setLog(msg);
            notify(msg, st.status === "failed");
          }
        } catch (e) {
          setLog("\u542F\u52A8\u5931\u8D25\uFF1A" + String(e));
          notify(String(e).replace(/^Error:\s*/, ""), true);
        }
      };
      const [autoAction, setAutoAction] = React13.useState(null);
      const controlAutopilot = async (action) => {
        if (projectId === null || autoAction !== null) return;
        setAutoAction(action);
        try {
          if (action === "resume") {
            setAuto(await api.autopilotResume({ projectId }));
            setLog("\u5DF2\u7EE7\u7EED\uFF1A\u505A\u5B8C\u7684\u4F1A\u81EA\u52A8\u8DF3\u8FC7");
            return;
          }
          const r = action === "pause" ? await api.autopilotPause({ projectId }) : await api.autopilotCancel({ projectId });
          const st = await api.autopilotStatus({ projectId });
          setAuto(st);
          if (st !== null && st.status !== "running") {
            setLog(autopilotEndMessage(st));
            await loadSeries(projectId);
            await refreshProjects();
          } else {
            setLog(r.note);
          }
        } catch (e) {
          notify(String(e).replace(/^Error:\s*/, ""), true);
        } finally {
          setAutoAction(null);
        }
      };
      const doGenerateEpisode = React13.useCallback(async () => {
        if (episodeId === null) return;
        setGenBusy(true);
        setLog(seriesDraft.cast.length === 0 ? "\u6B63\u5728\u7ACB\u9879\u5E76\u5199\u7B2C 1 \u96C6\uFF0C\u7EA6 1~3 \u5206\u949F\u2026" : "\u6B63\u5728\u5199\u672C\u96C6\u5267\u672C\uFF0C\u7EA6 1~2 \u5206\u949F\u2026");
        try {
          const r = await api.episodeScriptGenerate({ episodeId, hint: sentence.trim() });
          if (!r.ok) {
            setLog("\u5267\u672C\u751F\u6210\u5931\u8D25\uFF1A" + r.error);
            notify("\u5267\u672C\u751F\u6210\u5931\u8D25\uFF1A" + r.error, true);
            return;
          }
          await loadEpisode(episodeId);
          if (r.bibleCreated === true && projectId !== null) {
            await loadSeries(projectId);
            await refreshProjects();
          }
          setSentence("");
          setLog("\u672C\u96C6\u5267\u672C\u5DF2\u751F\u6210\uFF0C\u68C0\u67E5\u65E0\u8BEF\u540E\u5C31\u80FD\u751F\u6210\u672C\u96C6");
          notify(r.bibleCreated === true ? "\u5DF2\u7ACB\u9879\u5E76\u5199\u597D\u7B2C 1 \u96C6" : "\u672C\u96C6\u5267\u672C\u5DF2\u751F\u6210");
        } catch (e) {
          setLog("\u5267\u672C\u751F\u6210\u5931\u8D25\uFF1A" + String(e));
          notify("\u5267\u672C\u751F\u6210\u5931\u8D25\uFF1A" + String(e), true);
        } finally {
          setGenBusy(false);
        }
      }, [api, episodeId, projectId, sentence, seriesDraft.cast.length, loadEpisode, loadSeries, refreshProjects, notify]);
      const requestGenerateEpisode = () => {
        if (draft.shots.length === 0) {
          void doGenerateEpisode();
          return;
        }
        setConfirm({
          title: "\u91CD\u5199\u8FD9\u4E00\u96C6\uFF1F",
          description: "\u672C\u96C6\u5DF2\u6709\u7684\u5206\u955C\u548C\u63D0\u793A\u8BCD\u4F1A\u88AB\u6574\u4F53\u8986\u76D6\uFF0C\u5DF2\u751F\u6210\u7684\u753B\u9762\u4E5F\u9700\u8981\u91CD\u505A\u3002\u5267\u8BBE\u5B9A\u4E0E\u73ED\u5E95\u4E0D\u53D7\u5F71\u54CD\u3002",
          confirmLabel: "\u8986\u76D6\u5E76\u91CD\u5199",
          danger: true,
          onConfirm: doGenerateEpisode
        });
      };
      const doSaveEpisode = React13.useCallback(async () => {
        if (episodeId === null || saveBusy || !storyReady) return;
        const bad = draft.validate();
        if (bad !== null) {
          notify(bad, true);
          return;
        }
        setSaveBusy(true);
        try {
          const { episode, shots } = draft.payload();
          await api.episodeStoryboardSave({ episodeId, episode, shots });
          draft.markSaved();
          await loadEpisode(episodeId, true);
          await refreshProjects();
          setLog("\u672C\u96C6\u5DF2\u4FDD\u5B58");
          notify("\u672C\u96C6\u5DF2\u4FDD\u5B58");
        } catch (e) {
          notify("\u4FDD\u5B58\u5931\u8D25\uFF1A" + String(e), true);
        } finally {
          setSaveBusy(false);
        }
      }, [api, episodeId, draft, storyReady, saveBusy, loadEpisode, refreshProjects, notify]);
      const saveRef = React13.useRef(() => {
      });
      saveRef.current = () => {
        if (locked) return;
        if (episodeId !== null) {
          if (draft.dirty) void doSaveEpisode();
        } else if (seriesDraft.dirty) void doSaveSeries();
      };
      React13.useEffect(() => {
        const onKey = (e) => {
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
            e.preventDefault();
            saveRef.current();
          }
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
      }, []);
      const doRun = async () => {
        if (episodeId === null || !storyReady) return;
        if (draft.dirty) {
          notify("\u6709\u672A\u4FDD\u5B58\u7684\u6539\u52A8\uFF0C\u5148\u4FDD\u5B58\u518D\u751F\u6210", true);
          return;
        }
        setLog("\u672C\u96C6\u751F\u6210\u5DF2\u542F\u52A8\u2026");
        try {
          const { runId } = await api.runStart({ episodeId });
          setRun({ id: runId, status: "running" });
        } catch (e) {
          setLog("\u542F\u52A8\u5931\u8D25\uFF1A" + String(e));
          notify("\u542F\u52A8\u5931\u8D25\uFF1A" + String(e), true);
        }
      };
      const resolution = storyReady && story.episode?.videoResolution === "1080p" ? "1080p" : "720p";
      const applyResolution = async (next) => {
        if (episodeId === null || next === resolution) return;
        try {
          const r = await api.episodeSetResolution({ episodeId, resolution: next });
          await loadEpisode(episodeId, true);
          notify(r.discardedVideos > 0 ? `\u5DF2\u5207\u5230 ${next}\uFF0C${r.discardedVideos} \u6BB5\u89C6\u9891\u9700\u91CD\u65B0\u751F\u6210\uFF08\u5206\u955C\u56FE\u4FDD\u7559\uFF09` : `\u5DF2\u5207\u5230 ${next}`);
        } catch (e) {
          notify("\u5207\u6362\u5206\u8FA8\u7387\u5931\u8D25\uFF1A" + String(e), true);
        }
      };
      const requestResolution = (next) => {
        if (episodeId === null || next === resolution) return;
        const madeVideos = (storyReady ? story.shots : []).filter((x) => x?.videoUrl).length;
        if (madeVideos === 0) {
          void applyResolution(next);
          return;
        }
        setConfirm({
          title: `\u5207\u5230 ${next}\uFF1F\u5DF2\u751F\u6210\u7684 ${madeVideos} \u6BB5\u89C6\u9891\u8981\u91CD\u51FA`,
          description: `\u4E00\u96C6\u4E4B\u5185\u6240\u6709\u89C6\u9891\u6BB5\u5FC5\u987B\u540C\u4E00\u5206\u8FA8\u7387\uFF0C\u5426\u5219\u62FC\u51FA\u6765\u7684\u6210\u7247\u662F\u574F\u7684\uFF08\u5E27\u5C3A\u5BF8\u4E0D\u4E00\u81F4\uFF09\u3002\u6240\u4EE5\u6362\u6863\u4F1A\u4F5C\u5E9F\u8FD9 ${madeVideos} \u6BB5\u5E76\u91CD\u65B0\u751F\u6210\uFF0C\u8981\u91CD\u65B0\u82B1\u4E00\u6B21\u89C6\u9891\u7684\u94B1\u3002\u5206\u955C\u56FE\u4FDD\u7559\u3001\u4E0D\u7528\u91CD\u51FA\uFF0C\u5267\u672C\u4E5F\u4E0D\u53D7\u5F71\u54CD\u3002`,
          confirmLabel: `\u4F5C\u5E9F ${madeVideos} \u6BB5\u5E76\u5207\u5230 ${next}`,
          danger: true,
          onConfirm: () => applyResolution(next)
        });
      };
      const doStop = async (kind) => {
        if (!run?.id) return;
        setLog(kind === "pause" ? "\u6B63\u5728\u6682\u505C\u2026" : "\u6B63\u5728\u53D6\u6D88\u2026");
        try {
          const r = kind === "pause" ? await api.runPause({ runId: run.id }) : await api.runCancel({ runId: run.id });
          setLog(r.note);
          setRun({ id: run.id, status: kind === "pause" ? "paused" : "cancelled" });
          if (episodeId) await loadEpisode(episodeId, true);
        } catch (e) {
          notify((kind === "pause" ? "\u6682\u505C" : "\u53D6\u6D88") + "\u5931\u8D25\uFF1A" + String(e), true);
        }
      };
      const doResume = async () => {
        if (episodeId === null) return;
        setLog("\u7EE7\u7EED\u751F\u6210\uFF0C\u5DF2\u5B8C\u6210\u7684\u5206\u955C\u4F1A\u81EA\u52A8\u8DF3\u8FC7\u2026");
        try {
          const { runId } = await api.runResume({ episodeId });
          setRun({ id: runId, status: "running" });
        } catch (e) {
          notify("\u7EE7\u7EED\u5931\u8D25\uFF1A" + String(e), true);
        }
      };
      const addEpisode = React13.useCallback(async (pid) => {
        if (addBusy) return;
        setAddBusy(true);
        try {
          const ep = await api.episodeCreate({ projectId: pid });
          await refreshProjects();
          if (series?.project?.id === pid) await loadSeries(pid);
          openEpisode(pid, ep.id);
          notify("\u5DF2\u65B0\u589E\u4E00\u96C6");
        } catch (e) {
          notify("\u65B0\u589E\u5267\u96C6\u5931\u8D25\uFF1A" + String(e), true);
        } finally {
          setAddBusy(false);
        }
      }, [api, addBusy, refreshProjects, loadSeries, openEpisode, series, notify]);
      const requestRemoveEpisode = (ep) => {
        setConfirm({
          title: `\u5220\u9664\u7B2C ${ep.idx} \u96C6${ep.title ? `\u300C${ep.title}\u300D` : ""}\uFF1F`,
          description: "\u672C\u96C6\u7684\u5206\u955C\u4E0E\u5DF2\u751F\u6210\u7684\u7D20\u6750\u8BB0\u5F55\u4F1A\u4E00\u5E76\u5220\u9664\uFF1B\u540E\u9762\u7684\u96C6\u53F7\u4F1A\u81EA\u52A8\u5F80\u524D\u987A\u5EF6\u3002\u5267\u8BBE\u5B9A\u4E0E\u73ED\u5E95\u4E0D\u53D7\u5F71\u54CD\u3002",
          confirmLabel: "\u5220\u9664\u8FD9\u4E00\u96C6",
          danger: true,
          onConfirm: async () => {
            try {
              await api.episodeDelete({ id: ep.id });
              await refreshProjects();
              if (projectId !== null) await loadSeries(projectId);
              if (episodeId === ep.id) {
                setEpisodeId(null);
                setStory(null);
                setRun(null);
              }
              notify("\u5DF2\u5220\u9664\u8BE5\u96C6");
            } catch (e) {
              notify("\u5220\u9664\u5931\u8D25\uFF1A" + String(e), true);
            }
          }
        });
      };
      const requestRemoveSeries = () => {
        if (projectId === null) return;
        const name2 = selectedProject?.title ?? seriesDraft.title;
        setConfirm({
          title: `\u5220\u9664\u300C${name2}\u300D\uFF1F`,
          description: "\u8FD9\u90E8\u5267\u7684\u5168\u90E8\u5267\u96C6\u3001\u73ED\u5E95\u3001\u5206\u955C\u4E0E\u5DF2\u751F\u6210\u7684\u7D20\u6750\u8BB0\u5F55\u90FD\u4F1A\u4E00\u5E76\u5220\u9664\uFF0C\u4E14\u65E0\u6CD5\u6062\u590D\u3002",
          confirmLabel: "\u5220\u9664\u6574\u90E8\u5267",
          danger: true,
          onConfirm: async () => {
            try {
              await api.projectDelete({ id: projectId });
              await refreshProjects();
              setProjectId(null);
              setEpisodeId(null);
              setSeries(null);
              setStory(null);
              setRun(null);
              setLog("");
              notify("\u5DF2\u5220\u9664\u6574\u90E8\u5267");
            } catch (e) {
              notify("\u5220\u9664\u5931\u8D25\uFF1A" + String(e), true);
            }
          }
        });
      };
      const requestRemoveCastMember = (index) => {
        const member = seriesDraft.cast[index];
        if (!member) return;
        setConfirm({
          title: `\u628A\u300C${member.name || "\u8FD9\u4F4D\u89D2\u8272"}\u300D\u79FB\u51FA\u73ED\u5E95\uFF1F`,
          description: "\u4FDD\u5B58\u540E\u8BE5\u89D2\u8272\u7684\u5B9A\u5986\u56FE\u4F1A\u88AB\u5220\u9664\uFF1B\u5404\u96C6\u5206\u955C\u91CC\u5BF9\u5B83\u7684\u5F15\u7528\u9700\u8981\u4F60\u81EA\u5DF1\u6539\u6389\u3002",
          confirmLabel: "\u79FB\u51FA\u73ED\u5E95",
          danger: true,
          onConfirm: () => {
            seriesDraft.removeMember(index);
          }
        });
      };
      const requestRemoveShot = (index) => {
        if (draft.shots.length <= MIN_SHOTS) {
          notify(`\u5206\u955C\u4E0D\u80FD\u5C11\u4E8E ${MIN_SHOTS} \u4E2A\uFF08\u751F\u6210\u672C\u96C6\u7684\u4E0B\u9650\uFF09`, true);
          return;
        }
        setConfirm({
          title: `\u5220\u9664\u7B2C ${index + 1} \u955C\uFF1F`,
          description: "\u89C6\u9891\u6BB5\u662F\u9996\u5C3E\u5E27\u76F8\u8FDE\u7684\uFF0C\u76F8\u90BB\u955C\u5934\u5DF2\u751F\u6210\u7684\u89C6\u9891\u4F1A\u4F5C\u5E9F\u5E76\u9700\u8981\u91CD\u65B0\u751F\u6210\u3002",
          confirmLabel: "\u5220\u9664\u8FD9\u4E00\u955C",
          danger: true,
          onConfirm: () => {
            draft.removeShot(index);
          }
        });
      };
      if (env !== null && !env.arkKey) {
        return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-root", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(StudioTopBar, { crumbs: null, asideOpen: false, onToggleAside: null, onOpenProject: null }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { style: { flex: 1, display: "grid", placeItems: "center", padding: 40 }, children: /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-alert", style: { maxWidth: 560 }, children: [
            /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconWarningOutline16, { size: 16 }),
            /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { children: [
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { style: { fontWeight: 600, marginBottom: 4 }, children: "\u7F3A\u5C11 ARK_API_KEY" }),
              "\u8BF7\u5728 ",
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-code", children: "/Users/jerry/Desktop/product/comic-studio/.env" }),
              " \u91CC\u914D\u7F6E\u706B\u5C71\u65B9\u821F\u5BC6\u94A5\uFF0C \u7136\u540E\u91CD\u542F ",
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-code", children: "npm run web" }),
              "\u3002"
            ] })
          ] }) })
        ] });
      }
      const inEpisode = episodeId !== null;
      const inProject = projectId !== null;
      const projectMode = projects.find((p) => p.id === projectId)?.mode === "canvas" ? "canvas" : "studio";
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-root", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          StudioTopBar,
          {
            crumbs: selectedProject === null ? null : {
              project: selectedProject.title,
              episode: selectedEpisode === null ? null : `\u7B2C${selectedEpisode.idx}\u96C6${selectedEpisode.title ? " \xB7 " + selectedEpisode.title : ""}`
            },
            asideOpen,
            onToggleAside: () => setAsideOpen((v) => !v),
            onOpenProject: inEpisode && projectId !== null ? () => openProject(projectId) : null
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
          "div",
          {
            className: "cs-body",
            "data-aside": asideOpen ? "open" : "closed",
            style: { ["--cs-aside"]: asideOpen ? ASIDE_WIDTH : "0px" },
            children: [
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                ProjectRail,
                {
                  api,
                  projects,
                  projectsState,
                  addBusy,
                  refresh: refreshProjects,
                  retry: retryProjects,
                  projectId,
                  episodeId,
                  busy: locked,
                  ask: setConfirm,
                  notify,
                  onOpenProject: openProject,
                  onOpenEpisode: openEpisode,
                  onAddEpisode: addEpisode,
                  requestRemoveEpisode,
                  onProjectDeleted: () => {
                    setProjectId(null);
                    setEpisodeId(null);
                    setSeries(null);
                    setStory(null);
                    setRun(null);
                    setLog("");
                  }
                }
              ),
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("main", { className: "cs-main", children: !inProject ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-hero", children: [
                /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-hero-mark", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(GlyphClapper, { size: 26 }) }),
                /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("h1", { className: "cs-hero-title", children: "\u4E00\u90E8\u5267\uFF0C\u5F88\u591A\u96C6" }),
                /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("p", { className: "cs-hero-sub", children: "\u5DE6\u8FB9\u9009\u4E00\u90E8\u5267\uFF0C\u6216\u65B0\u5EFA\u4E00\u4E2A\u9879\u76EE\u3002\u4E00\u53E5\u8BDD\u7ACB\u9879\uFF0C\u5DE5\u573A\u4F1A\u5B9A\u4E0B\u5267\u540D\u3001\u4E3B\u7EBF\u4E0E\u89D2\u8272\u73ED\u5E95\uFF1B \u4E4B\u540E\u6BCF\u52A0\u4E00\u96C6\uFF0C\u90FD\u4F1A\u63A5\u7740\u524D\u9762\u7684\u5267\u60C5\u5F80\u4E0B\u5199\uFF0C\u4EBA\u7269\u548C\u753B\u98CE\u5168\u5267\u7EDF\u4E00\u3002" })
              ] }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
                /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cs-scroll", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-canvas", children: [
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-composer", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      "input",
                      {
                        value: sentence,
                        disabled: locked,
                        placeholder: inEpisode ? draft.shots.length > 0 ? "\u60F3\u600E\u4E48\u6539\u8FD9\u4E00\u96C6\uFF1F\uFF08\u7559\u7A7A\u5219\u987A\u7740\u524D\u60C5\u91CD\u5199\uFF09" : "\u8FD9\u4E00\u96C6\u60F3\u6F14\u4EC0\u4E48\uFF1F\u7559\u7A7A\u5219\u987A\u7740\u524D\u60C5\u81EA\u52A8\u63A5" : "\u4E00\u53E5\u8BDD\u6897\u6982\uFF0C\u4F8B\u5982\uFF1A\u9738\u9053\u603B\u88C1\u7231\u4E0A\u9152\u5427\u5C0F\u59B9\u7684\u723D\u5267",
                        onChange: (e) => setSentence(e.target.value),
                        onKeyDown: (e) => {
                          if (e.key !== "Enter" || locked) return;
                          if (inEpisode) requestGenerateEpisode();
                          else requestGenerateBible();
                        }
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "primary",
                        disabled: locked || (inEpisode ? !storyReady : !seriesReady || sentence.trim() === ""),
                        onClick: inEpisode ? requestGenerateEpisode : requestGenerateBible,
                        icon: genBusy ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconLoadingOutline16, { size: 16, className: "cs-spin" }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconSparkle16, { size: 16 }),
                        children: genBusy ? "\u751F\u6210\u4E2D" : inEpisode ? draft.shots.length > 0 ? "\u91CD\u5199\u672C\u96C6" : "\u751F\u6210\u672C\u96C6\u5267\u672C" : seriesDraft.cast.length > 0 ? "\u91CD\u65B0\u7ACB\u9879" : "\u751F\u6210\u5267\u8BBE\u5B9A"
                      }
                    )
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cs-composer-hint", children: inEpisode ? draft.shots.length > 0 ? "\u91CD\u5199\u4F1A\u8986\u76D6\u8FD9\u4E00\u96C6\u7684\u5206\u955C\uFF1B\u5267\u8BBE\u5B9A\u4E0E\u73ED\u5E95\u4E0D\u53D7\u5F71\u54CD\u3002" : "\u4F1A\u5E26\u7740\u5267\u8BBE\u5B9A\u4E0E\u524D\u9762\u5404\u96C6\u7684\u5267\u60C5\u6765\u5199\uFF0C\u4EBA\u7269\u53EA\u4ECE\u73ED\u5E95\u91CC\u6311\u3002" : seriesDraft.cast.length > 0 ? "\u91CD\u65B0\u7ACB\u9879\u4F1A\u8986\u76D6\u5267\u540D\u3001\u4E3B\u7EBF\u4E0E\u98CE\u683C\u8BCD\uFF0C\u5E76\u6309\u540D\u5B57\u5BF9\u9F50\u73ED\u5E95\u3002" : "\u5148\u7ACB\u9879\uFF1A\u5B9A\u4E0B\u5267\u540D\u3001\u5168\u5267\u4E3B\u7EBF\u3001\u7EDF\u4E00\u98CE\u683C\u8BCD\u548C\u89D2\u8272\u73ED\u5E95\uFF0C\u4E4B\u540E\u6BCF\u4E00\u96C6\u90FD\u6309\u5B83\u6765\u5199\u3002" }),
                  inEpisode && projectMode === "canvas" ? storyReady ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    CanvasView,
                    {
                      seriesDraft,
                      draft,
                      episodeIdx: seriesEpisodes.find((e) => e.id === episodeId)?.idx ?? null,
                      episodeCount: seriesEpisodes.length,
                      locked,
                      genBusy,
                      onGenerateScript: requestGenerateEpisode,
                      onOpenMedia: (src, kind) => openViewer([{ kind, src, title: "\u4EA7\u7269" }], 0)
                    }
                  ) : storyState === "error" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    LoadError,
                    {
                      what: "\u672C\u96C6\u5206\u955C",
                      className: "cs-empty",
                      onRetry: () => {
                        if (episodeId !== null) void loadEpisode(episodeId);
                      }
                    }
                  ) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Skeleton, { shape: "card", label: "\u6B63\u5728\u52A0\u8F7D\u672C\u96C6\u5206\u955C" }) : inEpisode ? storyReady ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    ScriptEditor,
                    {
                      draft,
                      cast,
                      stylePrefix,
                      liveById,
                      onViewShot: viewShot,
                      disabled: locked,
                      generating: genBusy,
                      running,
                      onOpenSeries: () => {
                        if (projectId !== null) openProject(projectId);
                      },
                      requestRemoveShot
                    }
                  ) : storyState === "error" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    LoadError,
                    {
                      what: "\u672C\u96C6\u5206\u955C",
                      className: "cs-empty",
                      onRetry: () => {
                        if (episodeId !== null) void loadEpisode(episodeId);
                      }
                    }
                  ) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Skeleton, { shape: "card", label: "\u6B63\u5728\u52A0\u8F7D\u672C\u96C6\u5206\u955C" }) : seriesReady ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    SeriesView,
                    {
                      draft: seriesDraft,
                      castLive,
                      episodes: seriesEpisodes,
                      disabled: locked,
                      onOpenEpisode: (epId) => {
                        if (projectId !== null) openEpisode(projectId, epId);
                      },
                      onAddEpisode: () => {
                        if (projectId !== null) void addEpisode(projectId);
                      },
                      requestRemoveEpisode,
                      requestRemoveCastMember,
                      requestRemoveSeries,
                      auto,
                      generating: genBusy,
                      addBusy,
                      onViewPortrait: (name2, src) => openViewer([{ kind: "image", src, title: name2, caption: "\u5B9A\u5986\u56FE \xB7 \u5168\u5267\u5171\u7528" }], 0)
                    }
                  ) : seriesState === "error" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    LoadError,
                    {
                      what: "\u5267\u8BBE\u5B9A",
                      className: "cs-empty",
                      onRetry: () => {
                        if (projectId !== null) void loadSeries(projectId);
                      }
                    }
                  ) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Skeleton, { shape: "card", label: "\u6B63\u5728\u52A0\u8F7D\u5267\u8BBE\u5B9A" })
                ] }) }),
                /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cs-dock", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("div", { className: "cs-dock-inner", children: inEpisode && projectMode === "canvas" ? (
                  /* 画布剧的底栏。
                   *
                   * **不能沿用表单那一套**：那里的「生成本集」跑的是方舟流水线
                   * （doRun → runStart → pipeline.ts → ark-adapter），而画布这条线
                   * 的引擎是 ComfyUI。0 镜时它恰好是灰的，但剧本一生成就会亮——
                   * 点下去就在一部画布剧上跑了方舟，产物落在两条线之间，谁也
                   * 说不清算哪边的。两条线零耦合这件事，要在这种地方守住。
                   *
                   * 「清晰度」同理：那是方舟的 720p/1080p 计价档，ComfyUI 那边
                   * 的分辨率由工作流和意图层的 resolution_tier 决定。 */
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-dock-meta", "aria-live": "polite", children: [
                      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: storyReady ? `${draft.shots.length} \u955C` : "\u8F7D\u5165\u4E2D\u2026" }),
                      storyReady && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SaveState, { dirty: draft.dirty }),
                      /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-dock-msg", title: log, children: log })
                    ] }),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "outline",
                        onClick: () => {
                          void doSaveEpisode();
                        },
                        disabled: locked || saveBusy || !draft.dirty,
                        title: !draft.dirty ? "\u6CA1\u6709\u672A\u4FDD\u5B58\u7684\u6539\u52A8" : void 0,
                        children: saveBusy ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58\u672C\u96C6"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.Button, { variant: "primary", disabled: true, title: "\u753B\u5E03\u8FD9\u6761\u7EBF\u8DD1\u5728 ComfyUI \u4E0A\uFF0C\u6267\u884C\u94FE\u8DEF\u8FD8\u6CA1\u5EFA", children: "\u751F\u6210\u6574\u96C6" })
                  ] })
                ) : inEpisode ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-dock-meta", "aria-live": "polite", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: storyReady ? `${draft.shots.length} \u955C` : "\u8F7D\u5165\u4E2D\u2026" }),
                    storyReady && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SaveState, { dirty: draft.dirty }),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-dock-msg", title: log, children: log })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("label", { className: "cs-dock-select", title: "\u89C6\u9891\u5206\u8FA8\u7387\u30021080p \u7684\u50CF\u7D20\u91CF\u662F 720p \u7684 2.25 \u500D\uFF0C\u65B9\u821F\u6309\u5206\u8FA8\u7387\u6863\u8BA1\u4EF7\u3002\u7AD6\u5C4F\u53D1\u77ED\u89C6\u9891\u5E73\u53F0 720p \u8DB3\u591F\u3002", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: "\u6E05\u6670\u5EA6" }),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(
                      "select",
                      {
                        value: resolution,
                        disabled: locked || !storyReady,
                        onChange: (e) => {
                          requestResolution(e.target.value);
                        },
                        children: [
                          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("option", { value: "720p", children: "720p \xB7 \u7701" }),
                          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("option", { value: "1080p", children: "1080p \xB7 \u8D35" })
                        ]
                      }
                    )
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    import_dsh_client_ui_primitives11.Button,
                    {
                      variant: "outline",
                      onClick: () => {
                        void doSaveEpisode();
                      },
                      disabled: locked || saveBusy || !draft.dirty,
                      title: !draft.dirty ? "\u6CA1\u6709\u672A\u4FDD\u5B58\u7684\u6539\u52A8" : void 0,
                      children: saveBusy ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58\u672C\u96C6"
                    }
                  ),
                  running ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "outline",
                        title: "\u505C\u5728\u5F53\u524D\u5206\u955C\u8FB9\u754C\uFF0C\u5DF2\u5B8C\u6210\u7684\u4FDD\u7559\uFF0C\u53EF\u7EE7\u7EED",
                        icon: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconPauseOutline16, { size: 16 }),
                        onClick: () => {
                          void doStop("pause");
                        },
                        children: "\u6682\u505C"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "outline",
                        className: "cs-btn-danger",
                        title: "\u4E2D\u65AD\u672C\u6B21\u751F\u6210\uFF0C\u4E0D\u518D\u7EE7\u7EED",
                        icon: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconStopFill16, { size: 16 }),
                        onClick: () => {
                          void doStop("cancel");
                        },
                        children: "\u53D6\u6D88"
                      }
                    )
                  ] }) : paused ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.Button, { variant: "primary", icon: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconPlayOutline16, { size: 16 }), onClick: () => {
                    void doResume();
                  }, children: "\u7EE7\u7EED\u751F\u6210" }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    import_dsh_client_ui_primitives11.Button,
                    {
                      variant: "primary",
                      icon: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconPlayOutline16, { size: 16 }),
                      disabled: genBusy || !storyReady || draft.shots.length < MIN_SHOTS,
                      title: draft.shots.length < MIN_SHOTS ? `\u81F3\u5C11 ${MIN_SHOTS} \u955C\u624D\u80FD\u751F\u6210` : void 0,
                      onClick: () => {
                        void doRun();
                      },
                      children: "\u751F\u6210\u672C\u96C6"
                    }
                  )
                ] }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-dock-meta", children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: seriesReady ? `${seriesEpisodes.length} \u96C6 \xB7 ${seriesDraft.cast.length} \u4F4D\u89D2\u8272` : "\u8F7D\u5165\u4E2D\u2026" }),
                    autoRunning ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-tag", "data-tone": "run", children: autopilotLabel(auto) }) : autoPaused ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-tag", "data-tone": "warn", children: "\u5DF2\u6682\u505C" }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(SaveState, { dirty: seriesDraft.dirty }),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-dock-msg", title: log, children: log })
                  ] }),
                  /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    import_dsh_client_ui_primitives11.Button,
                    {
                      variant: "outline",
                      onClick: () => {
                        void doSaveSeries();
                      },
                      disabled: locked || saveBusy || !seriesDraft.dirty,
                      title: !seriesDraft.dirty ? "\u6CA1\u6709\u672A\u4FDD\u5B58\u7684\u6539\u52A8" : void 0,
                      children: saveBusy ? "\u4FDD\u5B58\u4E2D\u2026" : "\u4FDD\u5B58\u5267\u8BBE\u5B9A"
                    }
                  ),
                  autoRunning ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "outline",
                        disabled: autoAction !== null,
                        icon: autoAction === "pause" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { size: 16 }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconPauseOutline16, { size: 16 }),
                        title: "\u5F53\u524D\u8FD9\u4E00\u6B65\u505A\u5B8C\u5C31\u505C\uFF0C\u5DF2\u5B8C\u6210\u7684\u90FD\u4FDD\u7559\uFF0C\u4E4B\u540E\u53EF\u4EE5\u7EE7\u7EED",
                        onClick: () => {
                          void controlAutopilot("pause");
                        },
                        children: autoAction === "pause" ? "\u6682\u505C\u4E2D" : "\u6682\u505C"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "outline",
                        className: "cs-btn-danger",
                        disabled: autoAction !== null,
                        icon: autoAction === "cancel" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { size: 16 }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconStopFill16, { size: 16 }),
                        title: "\u4E2D\u65AD\u6574\u6761\u6D41\u7A0B\uFF0C\u4E0D\u518D\u7EE7\u7EED\uFF1B\u5DF2\u5B8C\u6210\u7684\u90FD\u4FDD\u7559",
                        onClick: () => {
                          void controlAutopilot("cancel");
                        },
                        children: autoAction === "cancel" ? "\u505C\u6B62\u4E2D" : "\u505C\u6B62"
                      }
                    )
                  ] }) : autoPaused ? /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "outline",
                        className: "cs-btn-danger",
                        disabled: autoAction !== null,
                        icon: autoAction === "cancel" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { size: 16 }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconStopFill16, { size: 16 }),
                        title: "\u4E0D\u518D\u7EE7\u7EED\u8FD9\u4E00\u8D9F\uFF1B\u5DF2\u5B8C\u6210\u7684\u90FD\u4FDD\u7559",
                        onClick: () => {
                          void controlAutopilot("cancel");
                        },
                        children: autoAction === "cancel" ? "\u7ED3\u675F\u4E2D" : "\u7ED3\u675F"
                      }
                    ),
                    /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                      import_dsh_client_ui_primitives11.Button,
                      {
                        variant: "primary",
                        disabled: autoAction !== null,
                        icon: autoAction === "resume" ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(Spinner, { size: 16 }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconPlayOutline16, { size: 16 }),
                        title: "\u63A5\u7740\u4E0A\u6B21\u7684\u8FDB\u5EA6\u5F80\u4E0B\u8DD1\uFF0C\u5DF2\u5B8C\u6210\u7684\u81EA\u52A8\u8DF3\u8FC7",
                        onClick: () => {
                          void controlAutopilot("resume");
                        },
                        children: autoAction === "resume" ? "\u7EE7\u7EED\u4E2D" : "\u7EE7\u7EED"
                      }
                    )
                  ] }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                    import_dsh_client_ui_primitives11.Button,
                    {
                      variant: "primary",
                      icon: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconSparkle16, { size: 16 }),
                      disabled: locked || !seriesReady || autoState === "loading" || seriesDraft.cast.length === 0,
                      title: seriesDraft.cast.length === 0 ? "\u5148\u7ACB\u9879\uFF0C\u5B9A\u4E0B\u5267\u540D\u3001\u4E3B\u7EBF\u4E0E\u89D2\u8272\u73ED\u5E95" : void 0,
                      onClick: () => setAutoOpen(true),
                      children: "\u4E00\u952E\u6210\u7247"
                    }
                  )
                ] }) }) })
              ] }) }),
              /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
                PreviewPane,
                {
                  story: storyReady ? story : null,
                  storyState: inEpisode ? storyState : "ready",
                  inEpisode,
                  run,
                  api,
                  notify,
                  openViewer,
                  viewShot,
                  reload: async () => {
                    if (episodeId !== null) await loadEpisode(episodeId, true);
                  },
                  onCollapse: () => setAsideOpen(false)
                }
              )
            ]
          }
        ),
        toastNode,
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          AutopilotDialog,
          {
            open: autoOpen,
            episodes: seriesEpisodes,
            canMakeFilm: env === null || env.arkKey && env.ffmpeg,
            filmBlockedReason: env === null || env.arkKey && env.ffmpeg ? null : !env.arkKey ? "\u7F3A\u5C11 ARK_API_KEY\uFF0C\u51FA\u4E0D\u4E86\u56FE\u4E5F\u51FA\u4E0D\u4E86\u7247" : "\u627E\u4E0D\u5230 ffmpeg\uFF0C\u62FC\u4E0D\u51FA\u6210\u7247",
            onClose: () => setAutoOpen(false),
            onStart: (plan) => {
              void startAutopilot(plan);
            }
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
          MediaViewer,
          {
            request: viewer,
            onClose: () => setViewer(null),
            onIndex: (next) => setViewer((v) => v === null ? v : { ...v, index: next })
          }
        ),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ConfirmDialog, { request: confirm, onClose: () => setConfirm(null) })
      ] });
    }
    function SaveState({ dirty }) {
      if (dirty) return /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-tag", "data-tone": "warn", children: "\u672A\u4FDD\u5B58" });
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("span", { className: "cs-dock-saved", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconCheckOutline14, { size: 13 }),
        "\u5DF2\u4FDD\u5B58"
      ] });
    }
    function StudioTopBar({ crumbs, asideOpen, onToggleAside, onOpenProject }) {
      return /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("header", { className: "cs-topbar", children: [
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("span", { className: "cs-brand", children: [
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-brand-mark", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(GlyphMengxu, { size: 24 }) }),
          "\u68A6\u5E8F"
        ] }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-sep" }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("nav", { className: "cs-crumbs", children: crumbs === null ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-crumb", children: "\u672A\u9009\u62E9\u9879\u76EE" }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)(import_jsx_runtime13.Fragment, { children: [
          onOpenProject === null ? /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-crumb cs-crumb-cur", children: crumbs.project }) : /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("button", { type: "button", className: "cs-crumb cs-crumb-link", onClick: onOpenProject, title: "\u56DE\u5230\u5267\u8BBE\u5B9A", children: crumbs.project }),
          crumbs.episode !== null && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { children: "/" }),
          crumbs.episode !== null && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)("span", { className: "cs-crumb cs-crumb-cur", children: crumbs.episode })
        ] }) }),
        /* @__PURE__ */ (0, import_jsx_runtime13.jsxs)("div", { className: "cs-topbar-right", children: [
          onToggleAside !== null && /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.Tooltip, { label: asideOpen ? "\u6536\u8D77\u9884\u89C8\u680F" : "\u5C55\u5F00\u9884\u89C8\u680F", side: "bottom", children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(
            "button",
            {
              type: "button",
              className: "cs-iconbtn",
              onClick: onToggleAside,
              "aria-label": asideOpen ? "\u6536\u8D77\u9884\u89C8\u680F" : "\u5C55\u5F00\u9884\u89C8\u680F",
              "aria-pressed": asideOpen,
              children: /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(import_dsh_client_ui_primitives11.IconPanelLeftOutline16, { size: 16 })
            }
          ) }),
          /* @__PURE__ */ (0, import_jsx_runtime13.jsx)(ModeSwitch, {})
        ] })
      ] });
    }

    // src/client/remoteClient.ts
    var METHODS_WITHOUT_ARGS = /* @__PURE__ */ new Set(["envStatus", "projectList"]);
    function makeStudioApi(ctx) {
      const call = async (method, request) => {
        const payload = METHODS_WITHOUT_ARGS.has(method) ? { args: {} } : { args: { request } };
        const r = await ctx.connection.rpc.call("/api", `comicStudio/${method}`, payload);
        if (!r.ok) throw new Error(String(r.error));
        return r.value;
      };
      return {
        envStatus: () => call("envStatus"),
        // 项目 = 一部剧
        projectList: () => call("projectList"),
        projectCreate: (request) => call("projectCreate", request),
        projectRename: (request) => call("projectRename", request),
        projectDelete: (request) => call("projectDelete", request),
        projectDuplicate: (request) => call("projectDuplicate", request),
        projectGet: (request) => call("projectGet", request),
        projectSave: (request) => call("projectSave", request),
        projectBibleGenerate: (request) => call("projectBibleGenerate", request),
        // 一条龙：剧集 → 剧本 →（可选）出图出片成片。后台顺序跑，前端轮询。
        autopilotStart: (request) => call("autopilotStart", request),
        autopilotStatus: (request) => call("autopilotStatus", request),
        autopilotPause: (request) => call("autopilotPause", request),
        autopilotResume: (request) => call("autopilotResume", request),
        autopilotCancel: (request) => call("autopilotCancel", request),
        // 剧集 = 第 N 集
        episodeCreate: (request) => call("episodeCreate", request),
        episodeDelete: (request) => call("episodeDelete", request),
        episodeRename: (request) => call("episodeRename", request),
        episodeScriptGenerate: (request) => call("episodeScriptGenerate", request),
        episodeSetResolution: (request) => call("episodeSetResolution", request),
        episodeStoryboardGet: (request) => call("episodeStoryboardGet", request),
        episodeStoryboardSave: (request) => call("episodeStoryboardSave", request),
        // 生成运行
        runStart: (request) => call("runStart", request),
        runCancel: (request) => call("runCancel", request),
        runPause: (request) => call("runPause", request),
        runResume: (request) => call("runResume", request),
        runStatus: (request) => call("runStatus", request),
        shotRetry: (request) => call("shotRetry", request)
      };
    }

    // src/client/switchDock.ts
    var RELEASE_GRACE_MS = 160;
    var count = 0;
    var pending = null;
    var listeners2 = /* @__PURE__ */ new Set();
    function emit() {
      for (const l of listeners2) l();
    }
    var switchDock = {
      /** 排版内的切换按钮已挂载：悬浮兜底让位。 */
      acquire() {
        if (pending !== null) {
          clearTimeout(pending);
          pending = null;
        }
        count += 1;
        if (count === 1) emit();
      },
      /** 排版内的切换按钮已卸载：延时后交还给悬浮兜底。 */
      release() {
        count = Math.max(0, count - 1);
        if (count > 0) return;
        if (pending !== null) clearTimeout(pending);
        pending = setTimeout(() => {
          pending = null;
          emit();
        }, RELEASE_GRACE_MS);
      },
      /** 悬浮兜底是否该出现（无人占位且没有正在等待的让位）。 */
      isVacant: () => count === 0 && pending === null,
      subscribe(l) {
        listeners2.add(l);
        return () => {
          listeners2.delete(l);
        };
      }
    };

    // src/client/styles.ts
    var TAG_ID = "dsh-comic-studio/studio.css";
    var STUDIO_CSS = `
    /* \u9AA8\u67B6\u5C4F\u7684\u4E24\u4E2A\u8272\uFF1A\u5E95\u8272 + \u626B\u8FC7\u53BB\u7684\u90A3\u9053\u4EAE\u5E26\u3002
       \u539F\u6765\u5E95\u8272\u7528 --dsw-alias-bg-skeleton\u3001\u4EAE\u5E26\u76F4\u63A5\u5199 transparent\uFF0C\u4EAE\u5E26\u4E8E\u662F
       \u9732\u51FA\u7684\u662F\u5361\u7247\u80CC\u666F\u2014\u2014\u6D45\u8272\u4E3B\u9898\u4E0B\u4E24\u8005\u5DEE\u4E0D\u5230 4%\uFF0C\u6574\u6761\u9AA8\u67B6\u51E0\u4E4E\u770B\u4E0D\u89C1\uFF0C\u7B49\u4E8E
       \u6CA1\u6709\u52A0\u8F7D\u52A8\u753B\u3002\u6539\u6210\u540C\u4E00\u652F\u4E2D\u6027\u7070\u7684\u4E24\u4E2A\u900F\u660E\u5EA6\uFF1A\u6D45\u8272\u4E3B\u9898\u4E0A\u662F"\u66F4\u6DF1\u7684\u7070"\uFF0C
       \u6DF1\u8272\u4E3B\u9898\u4E0A\u662F"\u66F4\u4EAE\u7684\u7070"\uFF0C\u4E24\u8FB9\u90FD\u6709\u5BF9\u6BD4\u5EA6\uFF0C\u4E14\u4E0D\u5FC5\u5199\u4E24\u5957\u914D\u8272\u3002

       \u5B9A\u4E49\u5728 :root \u800C\u4E0D\u662F .cs-root\uFF1A\u9996\u5C4F\u906E\u7F69\uFF08\u89C1 heroBoot.ts\uFF09\u753B\u7684\u9AA8\u67B6\u5728\u5B98\u65B9
       hero \u91CC\uFF0C\u591F\u4E0D\u7740\u5DE5\u573A\u81EA\u5DF1\u7684\u6839\u5BB9\u5668\u3002 */
    :root{
      --cs-skel-base:rgba(128,128,128,.16);
      --cs-skel-shine:rgba(128,128,128,.32);
    }

    /* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 \u6839\u5BB9\u5668\u4E0E\u5916\u58F3 \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */
    .cs-root{
      position:absolute; inset:0; z-index:10;
      display:flex; flex-direction:column;
      box-sizing:border-box;
      background:var(--dsw-alias-bg-base);
      color:var(--dsw-alias-label-primary);
      font-family:var(--dsw-font-family);
      font-size:14px; line-height:22px;
      pointer-events:auto;
      animation:cs-fade .18s var(--ds-ease-in-out);
    }
    .cs-root *{box-sizing:border-box}
    /* \u8986\u76D6\u5C42\u91CC\u6CA1\u6709\u9875\u9762\u7EA7 reset\uFF0C\u6807\u9898/\u6BB5\u843D\u7684\u6D4F\u89C8\u5668\u9ED8\u8BA4\u5916\u8FB9\u8DDD\u4F1A\u628A\u7559\u767D\u6491\u6B6A\u3002 */
    .cs-root h1,.cs-root h2,.cs-root h3,.cs-root p{margin:0;font-size:inherit;font-weight:inherit}
    @keyframes cs-fade{from{opacity:0}}
    @keyframes cs-rise{from{opacity:0;transform:translateY(4px)}}
    @keyframes cs-spin{to{transform:rotate(360deg)}}
    @keyframes cs-pulse{50%{opacity:.45}}
    @keyframes cs-shimmer{from{background-position:100% 50%}to{background-position:0 50%}}
    @media (prefers-reduced-motion:reduce){
      .cs-root,.cs-root *{animation:none!important;transition:none!important}
      /* \u4F46**\u52A0\u8F7D\u6307\u793A\u4E0D\u80FD\u4E00\u8D77\u6390\u6389**\uFF1A\u8FD9\u6761\u89C4\u5219\u539F\u6765\u662F\u4E00\u5200\u5207\u7684 !important\uFF0C
         \u7ED3\u679C\u628A\u5168\u7AD9\u552F\u4E00\u8868\u793A"\u6B63\u5728\u5FD9"\u7684\u52A8\u6548\uFF08\u8F6C\u5708\u3001\u9AA8\u67B6\u626B\u5149\uFF09\u4E5F\u505C\u6210\u4E86\u9759\u6B62\u56FE\u5F62\u2014\u2014
         \u8F6C\u5708\u505C\u4F4F\u5C31\u662F\u4E2A\u6B7B\u6389\u7684\u56FE\u6807\uFF0C\u7528\u6237\u53EA\u4F1A\u4EE5\u4E3A\u754C\u9762\u5361\u4E86\u3002
         \u51CF\u5C11\u52A8\u6548\u8981\u907F\u514D\u7684\u662F\u4F4D\u79FB/\u65CB\u8F6C\u8FD9\u7C7B\u524D\u5EAD\u523A\u6FC0\uFF0C\u4E0D\u662F"\u522B\u544A\u8BC9\u6211\u5728\u52A0\u8F7D"\uFF0C
         \u6240\u4EE5\u8FD9\u91CC\u628A\u5B83\u4EEC\u6362\u6210\u7EAF\u4E0D\u900F\u660E\u5EA6\u7684\u547C\u5438\uFF0C\u65E2\u4E0D\u52A8\u4E5F\u4ECD\u7136\u5728\u52A8\u3002 */
      .cs-root .cs-spin,
      .cs-root .cs-skel i,
      .cs-root .cs-cell-skel{animation:cs-pulse 1.6s ease-in-out infinite!important}
    }

    /* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 \u9876\u680F \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */
    .cs-topbar{
      flex:none; height:52px; display:flex; align-items:center; gap:12px;
      padding:0 14px 0 18px;
      border-bottom:1px solid var(--dsw-alias-border-l1);
    }
    .cs-brand{display:flex;align-items:center;gap:8px;flex:none;font-size:15px;font-weight:600;letter-spacing:.01em}
    /* \u54C1\u724C\u6807\u76F4\u63A5\u9732\u51FA\u56FE\u5F62\u672C\u8EAB\uFF0C\u4E0D\u518D\u5957 shell \u54C1\u724C\u8272\u7684\u65B9\u5757\u5E95\uFF1A\u90A3\u4E2A\u5E95\u8272\u662F
       --dsw-alias-brand-primary\uFF08DeepSeek \u7684\u84DD\uFF09\uFF0C\u5957\u5728\u68A6\u5E8F\u7684\u6807\u4E0B\u9762\u7B49\u4E8E\u4E24\u4E2A\u724C\u5B50
       \u53E0\u5728\u4E00\u8D77\u3002\u56FE\u5F62\u81EA\u5E26\u67D4\u94B4\u84DD\uFF0C\u6D45\u8272\u6DF1\u8272\u4E24\u5957\u5E95\u4E0A\u90FD\u7AD9\u5F97\u4F4F\u3002 */
    .cs-brand-mark{width:26px;height:26px;display:grid;place-items:center;flex:none}
    .cs-sep{flex:none;width:1px;height:18px;background:var(--dsw-alias-border-l2)}
    .cs-crumbs{display:flex;align-items:center;gap:6px;min-width:0;flex:1;font-size:13px;color:var(--dsw-alias-label-tertiary)}
    .cs-crumb{max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cs-crumb-cur{color:var(--dsw-alias-label-primary);font-weight:500}
    .cs-crumb-link{
      border:none;background:transparent;font:inherit;font-size:13px;padding:2px 6px;margin-left:-6px;
      border-radius:7px;color:var(--dsw-alias-label-tertiary);cursor:pointer;
    }
    .cs-crumb-link:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
    .cs-topbar-right{flex:none;display:flex;align-items:center;gap:8px}

    /* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 \u4E09\u680F\u4E3B\u4F53 \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */
    /* grid-template-rows:100% \u662F\u5FC5\u987B\u7684\uFF1A\u4E0D\u5199\u6B7B\u884C\u9AD8\u65F6\u8FD9\u4E00\u884C\u6309 auto \u8BA1\u7B97\uFF0C
       \u7B49\u4E8E"\u8DDF\u7740\u5185\u5BB9\u957F"\uFF0C\u4E2D\u680F\u5185\u90E8\u90A3\u6761 flex:1 \u7684\u6EDA\u52A8\u533A\u5C31\u6C38\u8FDC\u6491\u4E0D\u51FA\u6EDA\u52A8\u6761\uFF0C
       \u5E95\u90E8\u52A8\u4F5C\u6761\u4F1A\u88AB\u9876\u5230\u89C6\u53E3\u4EE5\u5916\u3002AppFrame \u81EA\u5DF1\u4E5F\u662F\u8FD9\u4E48\u5199\u7684\u3002 */
    .cs-body{
      flex:1; min-height:0; display:grid;
      grid-template-columns:var(--cs-rail,250px) minmax(0,1fr) var(--cs-aside,352px);
      grid-template-rows:100%;
      transition:grid-template-columns .26s var(--ds-ease-in-out);
    }
    .cs-body > *{min-height:0}
    /* \u6536\u8D77\u65F6\u5217\u5BBD\u5F52\u96F6\uFF0Cborder-box \u4F1A\u628A 1px \u5DE6\u8FB9\u6846\u7559\u5728\u96F6\u5BBD\u5217\u91CC\u663E\u6210\u4E00\u6839\u7AD6\u7EBF\u3002 */
    .cs-body[data-aside="closed"] .cs-aside{border-left-color:transparent}

    /* \u2500\u2500 \u5DE6\u680F\uFF1A\u9879\u76EE \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
    .cs-rail{
      min-width:0; display:flex; flex-direction:column; overflow:hidden;
      border-right:1px solid var(--dsw-alias-border-l1);
      background:var(--dsw-specific-sidebar-fill);
    }
    .cs-rail-head{flex:none;display:flex;align-items:center;gap:6px;padding:14px 10px 6px 16px}
    .cs-rail-title{flex:1;font-size:12px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary)}
    .cs-rail-list{flex:1;min-height:0;overflow-y:auto;padding:2px 8px 16px}
    .cs-rail-empty{padding:28px 16px;text-align:center;font-size:12px;line-height:20px;color:var(--dsw-alias-label-caption)}
    /* \u300C\u52A0\u8F7D\u5931\u8D25\u300D\u8DDF\u300C\u8FD8\u6CA1\u6709\u5267\u76EE\u300D\u5FC5\u987B\u957F\u5F97\u4E0D\u4E00\u6837\uFF1A\u524D\u8005\u662F\u80FD\u91CD\u8BD5\u7684\u9519\u8BEF\uFF0C\u540E\u8005\u662F
       \u53EB\u4F60\u53BB\u5EFA\u4E00\u90E8\u3002\u539F\u6765\u4E24\u79CD\u60C5\u51B5\u90FD\u6E32\u67D3\u6210\u540C\u4E00\u53E5\u7A7A\u6001\u6587\u6848\uFF0C\u7F51\u7EDC\u65AD\u4E86\u770B\u7740\u50CF\u8D26\u53F7\u7A7A\u7684\u3002 */
    .cs-rail-empty[data-tone="err"],.cs-empty[data-tone="err"]{color:var(--dsw-alias-state-error-primary)}
    .cs-rail-retry{
      margin-top:8px;padding:4px 10px;border-radius:8px;font:inherit;font-size:12px;cursor:pointer;
      border:1px solid var(--dsw-alias-border-l2);background:transparent;color:var(--dsw-alias-label-secondary);
    }
    .cs-rail-retry:hover{background:var(--dsw-specific-sidebar-nav-item-hover)}
    .cs-rail-retry:disabled{cursor:default;opacity:.55}

    /* \u2500\u2500 \u56FE\u7247\uFF1A\u7B49\u5B83\u771F\u7684\u89E3\u7801\u5B8C\u518D\u6DE1\u5165 \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
       \u539F\u6765\u6DE1\u5165\u6302\u7684\u662F CSS animation\uFF0C\u4E00\u6302\u8F7D\u5C31\u64AD\u2014\u2014\u6162\u7F51\u4E0B\u7528\u6237\u5148\u770B\u5230\u4E00\u4E2A\u7A7A\u6846
       \u4F18\u96C5\u5730\u6DE1\u8FDB\u6765\uFF0C\u56FE\u7247\u5B57\u8282\u5230\u9F50\u65F6\u518D"\u556A"\u5730\u786C\u8DF3\u51FA\u6765\uFF0C\u7B49\u4E8E\u628A\u52A0\u8F7D\u53CD\u9988\u7528\u5728\u4E86
       \u6700\u6CA1\u7528\u7684\u5730\u65B9\u3002\u6539\u6210\u7531 <Img>\uFF08Loading.tsx\uFF09\u5728 onLoad \u65F6\u7FFB data-load\uFF0C
       \u6DE1\u5165\u8FD9\u624D\u5BF9\u5E94"\u56FE\u597D\u4E86"\u3002 */
    .cs-root img[data-load]{transition:opacity .28s var(--ds-ease-in-out)}
    .cs-root img[data-load="loading"]{opacity:0}
    .cs-root img[data-load="ready"]{opacity:1}
    @media (prefers-reduced-motion:reduce){.cs-root img[data-load]{transition:none}}

    .cs-proj{margin-bottom:1px}
    .cs-proj-row{
      display:flex;align-items:center;gap:4px;height:34px;padding:0 4px 0 4px;
      border-radius:10px;cursor:pointer;color:var(--dsw-alias-label-primary);
      transition:background .12s var(--ds-ease-in-out);
    }
    .cs-proj-row:hover{background:var(--dsw-specific-sidebar-nav-item-hover)}
    .cs-proj-row[data-active="true"]{background:var(--dsw-specific-sidebar-nav-item-active)}
    /* \u8FD9\u90E8\u5267\u88AB\u9009\u4E2D\u3001\u4F46\u5F53\u524D\u770B\u7684\u662F\u5B83\u4E0B\u9762\u67D0\u4E00\u96C6\uFF1A\u5267\u540D\u884C\u53EA\u52A0\u4E00\u9053\u5DE6\u4FA7\u6807\u5C3A\uFF0C
       \u4E0D\u62A2\u96C6\u884C\u7684\u9AD8\u4EAE\u2014\u2014\u4E24\u7EA7\u5BFC\u822A\u8981\u80FD\u4E00\u773C\u770B\u51FA"\u5728\u54EA\u4E00\u5C42"\u3002 */
    .cs-proj-row[data-within="true"]{box-shadow:inset 2px 0 0 var(--dsw-alias-border-l4)}
    .cs-twisty{
      flex:none;width:18px;height:18px;display:grid;place-items:center;border:none;padding:0;
      background:transparent;color:var(--dsw-alias-label-caption);cursor:pointer;border-radius:5px;
      transition:transform .16s var(--ds-ease-in-out);
    }
    .cs-twisty[data-open="true"]{transform:rotate(90deg)}
    .cs-proj-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;font-weight:500}
    .cs-proj-count{
      flex:none;font-size:11px;color:var(--dsw-alias-label-caption);
      font-variant-numeric:tabular-nums;padding-right:2px;
    }
    .cs-row-more{
      flex:none;width:24px;height:24px;display:grid;place-items:center;border:none;padding:0;
      background:transparent;color:var(--dsw-alias-label-tertiary);border-radius:7px;cursor:pointer;
      opacity:0;transition:opacity .12s,background .12s;
    }
    .cs-proj-row:hover .cs-row-more,.cs-row-more[data-open="true"]{opacity:1}
    .cs-row-more:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}

    .cs-eps{display:flex;flex-direction:column;gap:1px;padding:1px 0 4px}
    .cs-ep{
      display:flex;align-items:center;gap:7px;width:calc(100% - 20px);height:30px;margin-left:20px;
      padding:0 6px 0 8px;border:none;background:transparent;text-align:left;font:inherit;
      border-radius:8px;cursor:pointer;font-size:13px;color:var(--dsw-alias-label-secondary);
      transition:background .12s var(--ds-ease-in-out);
    }
    .cs-ep:focus-visible,.cs-shot-head:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
    .cs-ep:hover{background:var(--dsw-specific-sidebar-nav-item-hover)}
    .cs-ep-row[data-active="true"] .cs-ep{background:var(--dsw-specific-sidebar-nav-item-active-accent);color:var(--dsw-alias-label-primary);font-weight:500}
    .cs-ep-idx{flex:none;min-width:16px;text-align:right;font-size:11px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}
    .cs-ep-name{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;text-align:left}
    .cs-ep-empty{margin-left:20px;padding:4px 8px;font-size:12px;color:var(--dsw-alias-label-dimmed)}
    /* \u5267\u96C6\u884C = \u5BFC\u822A\u6309\u94AE + hover \u624D\u51FA\u73B0\u7684 \u22EF \u83DC\u5355\u3002\u6309\u94AE\u4E0D\u80FD\u5957\u6309\u94AE\uFF0C\u6240\u4EE5\u5916\u9762\u5305\u4E00\u5C42\u3002 */
    .cs-ep-row{display:flex;align-items:center;gap:2px;padding-right:4px}
    .cs-ep-row .cs-ep{flex:1;width:auto;margin-right:0}
    .cs-ep-row .cs-row-more{width:22px;height:22px;border-radius:6px}
    .cs-ep-row:hover .cs-row-more,.cs-ep-row .cs-row-more[data-open="true"]{opacity:1}
    .cs-rename-ep{margin-left:20px}
    .cs-rename{
      width:100%;height:26px;padding:0 6px;border-radius:7px;font:inherit;font-size:13px;
      border:1px solid var(--dsw-alias-brand-primary);background:var(--dsw-specific-input-major);
      color:var(--dsw-alias-label-primary);outline:none;
    }

    /* \u2500\u2500 \u4E2D\u680F\uFF1A\u7F16\u8F91\u533A \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
    .cs-main{min-width:0;display:flex;flex-direction:column;position:relative;overflow:hidden}
    .cs-scroll{flex:1;min-height:0;overflow-y:auto;padding:20px 24px 28px}
    .cs-canvas{max-width:880px;margin:0 auto;display:flex;flex-direction:column;gap:14px}

    .cs-hero{
      flex:1;min-height:0;display:flex;flex-direction:column;align-items:center;justify-content:center;
      gap:14px;padding:32px 40px 64px;text-align:center;animation:cs-rise .22s var(--ds-ease-in-out);
    }
    .cs-hero-mark{
      width:56px;height:56px;border-radius:18px;display:grid;place-items:center;
      background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
    }
    .cs-hero-title{font:var(--dsw-font-l-20);font-weight:600}
    .cs-hero-sub{max-width:430px;font-size:13px;line-height:21px;color:var(--dsw-alias-label-tertiary)}
    .cs-hero-form{width:min(560px,100%);margin-top:6px;display:flex;flex-direction:column;gap:10px}

    /* \u4E00\u53E5\u8BDD\u6897\u6982\u8F93\u5165\u6761\uFF1A\u5BF9\u9F50 shell \u7684 composer \u8BED\u6C47 */
    .cs-composer{
      display:flex;align-items:center;gap:8px;padding:6px 6px 6px 16px;
      border:1px solid var(--dsw-alias-border-l2);border-radius:23px;
      background:var(--dsw-alias-bg-layer-1);box-shadow:var(--dsw-shadow-lv2);
      transition:border-color .16s var(--ds-ease-in-out),box-shadow .16s var(--ds-ease-in-out);
    }
    .cs-composer:focus-within{border-color:var(--dsw-alias-border-l4);box-shadow:var(--dsw-shadow-lv3)}
    .cs-composer input{
      flex:1;min-width:0;height:34px;border:none;outline:none;background:transparent;
      font:inherit;font-size:14px;color:var(--dsw-alias-label-primary);
    }
    .cs-composer input::placeholder{color:var(--dsw-alias-label-dimmed)}
    .cs-composer-hint{padding:0 14px;font-size:12px;color:var(--dsw-alias-label-caption);text-align:center}

    /* \u5361\u7247 */
    .cs-card{
      border:1px solid var(--dsw-alias-border-l2);border-radius:14px;
      background:var(--dsw-alias-bg-layer-1);padding:14px 16px 16px;
    }
    .cs-card-head{display:flex;align-items:center;gap:8px;min-height:24px;margin-bottom:12px}
    .cs-card-title{font-size:13px;font-weight:600;letter-spacing:.01em}
    .cs-card-note{font-size:12px;color:var(--dsw-alias-label-caption)}
    .cs-card-actions{margin-left:auto;display:flex;align-items:center;gap:6px}

    .cs-grid2{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:12px}
    .cs-field{display:flex;flex-direction:column;gap:5px;min-width:0}
    .cs-field-wide{grid-column:1/-1}
    .cs-label{font-size:12px;color:var(--dsw-alias-label-tertiary)}
    .cs-in{
      width:100%;height:34px;padding:0 10px;font:inherit;font-size:13px;
      border:1px solid var(--dsw-alias-border-l2);border-radius:9px;
      background:var(--dsw-specific-input-major);color:var(--dsw-alias-label-primary);
      outline:none;transition:border-color .14s,box-shadow .14s;
    }
    .cs-in::placeholder{color:var(--dsw-alias-label-dimmed)}
    .cs-in:hover:not(:disabled):not(:focus){border-color:var(--dsw-alias-border-l3)}
    .cs-in:focus{border-color:var(--dsw-alias-brand-primary);box-shadow:0 0 0 3px var(--dsw-alias-interactive-bg-hover)}
    .cs-in:disabled{opacity:.55;cursor:not-allowed}
    textarea.cs-in{height:auto;min-height:56px;padding:8px 10px;line-height:20px;resize:vertical}
    .cs-in-num{width:64px;text-align:center;font-variant-numeric:tabular-nums}
    .cs-in-color{
      width:34px;height:28px;padding:2px;border:1px solid var(--dsw-alias-border-l2);
      border-radius:8px;background:var(--dsw-specific-input-major);cursor:pointer;
    }
    .cs-in-color::-webkit-color-swatch-wrapper{padding:0}
    .cs-in-color::-webkit-color-swatch{border:none;border-radius:6px}

    /* \u89D2\u8272\u884C */
    .cs-char{display:flex;align-items:center;gap:8px;padding:4px 0}
    .cs-char-face{
      flex:none;width:34px;height:34px;border-radius:10px;overflow:hidden;
      background:var(--dsw-alias-bg-module-platform);display:grid;place-items:center;
      color:var(--dsw-alias-label-caption);font-size:11px;
    }
    .cs-char-face img{width:100%;height:100%;object-fit:cover;display:block}
    .cs-char-face-btn{position:relative;padding:0;border:none;cursor:zoom-in;overflow:hidden}
    .cs-char-name{width:120px;flex:none}
    .cs-char-look{flex:1;min-width:0}

    /* \u5267\u96C6\u9875\u91CC\u300C\u7EE7\u627F\u81EA\u5267\u8BBE\u5B9A\u300D\u7684\u53EA\u8BFB\u533A\uFF1A\u89C6\u89C9\u4E0A\u8981\u660E\u663E\u6BD4\u53EF\u7F16\u8F91\u5B57\u6BB5\u8F7B\u3002 */
    .cs-inherit{
      display:flex;flex-direction:column;align-items:flex-start;gap:8px;
      margin-top:12px;padding:10px 12px;border-radius:11px;
      background:var(--dsw-alias-bg-module-platform);
    }
    .cs-inherit-row{display:flex;align-items:baseline;gap:10px;width:100%;min-width:0}
    .cs-inherit-row .cs-label{flex:none;width:60px}
    .cs-inherit-text{flex:1;min-width:0;font-size:12px;line-height:19px;color:var(--dsw-alias-label-secondary);word-break:break-word}

    /* \u5267\u8BBE\u5B9A\u9875\u7684\u5206\u96C6\u5217\u8868 */
    .cs-eplist{display:flex;flex-direction:column;gap:6px}
    .cs-eprow{display:flex;align-items:center;gap:4px}
    .cs-eprow-main{
      flex:1;min-width:0;display:flex;align-items:center;gap:12px;padding:10px 12px;
      border:1px solid var(--dsw-alias-border-l2);border-radius:11px;
      background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);
      font:inherit;text-align:left;cursor:pointer;
      transition:border-color .14s var(--ds-ease-in-out),background .14s var(--ds-ease-in-out);
    }
    .cs-eprow-main:hover{border-color:var(--dsw-alias-border-l4);background:var(--dsw-alias-interactive-bg-hover)}
    .cs-eprow-idx{
      flex:none;padding:3px 8px;border-radius:7px;font-size:11px;font-weight:600;
      font-variant-numeric:tabular-nums;white-space:nowrap;
      background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
    }
    .cs-eprow-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:2px}
    .cs-eprow-title{font-size:13px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cs-eprow-log{font-size:12px;color:var(--dsw-alias-label-caption);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cs-eprow-meta{flex:none}
    /* \u6279\u91CF\u5199\u4F5C\u7684\u6A2A\u5E45\uFF1A\u5361\u7247\u9876\u90E8\u4E00\u6761\uFF0C\u8BF4\u6E05"\u6B63\u5728\u5199\u7B2C\u51E0\u96C6\u3001\u8FD8\u8981\u591A\u4E45\u3001\u53BB\u54EA\u505C"\u3002 */
    .cs-batchbar{
      display:flex;align-items:center;gap:7px;margin-bottom:10px;padding:8px 10px;
      border-radius:9px;font-size:12px;line-height:18px;
      background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-state-business-primary);
    }
    .cs-batchbar[data-tone="err"]{
      background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary);
    }
    .cs-batchbar[data-tone="warn"]{
      background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label);
    }

    /* \u4E00\u952E\u6210\u7247\u7684\u9009\u9879\u5F39\u7A97 */
    /* \u505A\u5230\u54EA\u4E00\u6B65\uFF0C\u662F\u8FD9\u4E2A\u5F39\u7A97\u91CC\u6700\u8D35\u7684\u4E00\u4E2A\u9009\u62E9\u2014\u2014\u6240\u4EE5\u4E0D\u7528\u4E0B\u62C9\u4E5F\u4E0D\u7528\u5355\u9009\u5706\u70B9\uFF0C
       \u644A\u6210\u4E24\u5F20\u5361\u7247\uFF0C\u5404\u81EA\u628A"\u4F1A\u53D1\u751F\u4EC0\u4E48"\u5199\u5728\u8138\u4E0A\u3002 */
    .cs-scope{display:grid;grid-template-columns:1fr 1fr;gap:8px}
    .cs-scope-card{
      display:flex;flex-direction:column;gap:4px;align-items:flex-start;text-align:left;
      padding:11px 12px;border-radius:10px;cursor:pointer;
      border:1px solid var(--dsw-alias-border-primary);background:var(--dsw-alias-bg-module-platform);
      transition:border-color .14s,background .14s;
    }
    .cs-scope-card:hover:not(:disabled){border-color:var(--dsw-alias-border-secondary)}
    .cs-scope-card[data-on="true"]{
      border-color:var(--dsw-alias-button-primary-fill);
      background:var(--dsw-alias-state-business-tertiary);
    }
    .cs-scope-card:disabled{opacity:.5;cursor:not-allowed}
    .cs-scope-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary)}
    .cs-scope-note{font-size:11.5px;line-height:17px;color:var(--dsw-alias-label-tertiary)}
    .cs-batch-summary > div + div{margin-top:3px}
    .cs-batch{display:flex;flex-direction:column;gap:14px}
    .cs-batch-row{display:flex;align-items:center;gap:8px}
    .cs-batch-label{font-size:13px;color:var(--dsw-alias-label-secondary)}
    .cs-batch-check{display:flex;align-items:flex-start;gap:8px;font-size:13px;line-height:20px;cursor:pointer}
    .cs-batch-check input{flex:none;width:15px;height:15px;margin:3px 0 0;accent-color:var(--dsw-alias-button-primary-fill);cursor:pointer}
    .cs-batch-summary{
      padding:9px 11px;border-radius:9px;font-size:12px;line-height:19px;
      background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
    }
    .cs-batch-summary[data-empty="true"]{color:var(--dsw-alias-state-warn-label);background:var(--dsw-alias-state-warn-tertiary)}

    /* \u72B6\u6001\u5FBD\u6807 */
    /* max-width \u662F\u5FC5\u987B\u7684\uFF1A\u5931\u8D25\u6001\u7684 error \u6587\u672C\u53EF\u80FD\u6709\u4E00\u6574\u6BB5\uFF08\u65B9\u821F\u98CE\u63A7\u90A3\u79CD\uFF09\uFF0C
       \u4E0D\u5C01\u9876\u7684\u8BDD\u8FD9\u4E00\u679A\u5FBD\u6807\u4F1A\u628A\u6574\u884C\u7684\u6807\u9898\u3001\u65F6\u957F\u3001\u6298\u53E0\u7BAD\u5934\u5168\u6324\u51FA\u53EF\u89C6\u533A\u3002 */
    .cs-tag{
      display:inline-flex;align-items:center;gap:4px;flex:none;height:20px;padding:0 7px;
      border-radius:6px;font-size:11px;font-weight:500;line-height:1;
      white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:160px;
      background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-tertiary);
    }
    .cs-tag[data-tone="ok"]{background:var(--dsw-alias-state-success-tertiary);color:var(--dsw-alias-state-success-primary)}
    .cs-tag[data-tone="run"]{background:var(--dsw-alias-state-business-tertiary);color:var(--dsw-alias-state-business-primary)}
    .cs-tag[data-tone="warn"]{background:var(--dsw-alias-state-warn-tertiary);color:var(--dsw-alias-state-warn-label)}
    .cs-tag[data-tone="err"]{background:var(--dsw-alias-interactive-bg-hover-danger);color:var(--dsw-alias-state-error-primary)}

    /* \u5206\u955C\u5361 */
    .cs-shots{display:flex;flex-direction:column;gap:8px}
    .cs-shot{
      border:1px solid var(--dsw-alias-border-l2);border-radius:13px;
      background:var(--dsw-alias-bg-layer-1);overflow:hidden;
      transition:border-color .14s var(--ds-ease-in-out),box-shadow .14s var(--ds-ease-in-out);
    }
    .cs-shot:hover{border-color:var(--dsw-alias-border-l3)}
    .cs-shot[data-open="true"]{border-color:var(--dsw-alias-border-l3);box-shadow:var(--dsw-shadow-lv1)}
    .cs-shot-head{display:flex;align-items:center;gap:10px;padding:8px 10px 8px 10px;cursor:pointer;user-select:none}
    .cs-shot-head:hover{background:var(--dsw-alias-interactive-bg-hover)}
    .cs-shot-no{
      flex:none;width:26px;height:26px;border-radius:8px;display:grid;place-items:center;
      background:var(--dsw-alias-bg-module-platform);color:var(--dsw-alias-label-secondary);
      font-size:12px;font-weight:600;font-variant-numeric:tabular-nums;
    }
    .cs-shot-thumb{
      flex:none;width:18px;height:32px;border-radius:4px;object-fit:cover;display:block;
      background:var(--dsw-alias-bg-module-platform);
    }
    /* \u5E95\u8272\u7ED9\u5728**\u6309\u94AE**\u4E0A\u800C\u4E0D\u662F <img> \u4E0A\uFF1A\u56FE\u7247\u5728\u52A0\u8F7D\u671F\u95F4\u662F opacity:0\uFF08\u89C1
       img[data-load]\uFF09\uFF0C\u8FDE\u5B83\u81EA\u5DF1\u7684\u80CC\u666F\u4E00\u8D77\u900F\u660E\u6389\uFF0C\u4E8E\u662F\u7F29\u7565\u56FE\u4F4D\u7F6E\u4F1A\u7A7A\u4E00\u5757\u3002
       \u628A\u5360\u4F4D\u8272\u653E\u5728\u5BB9\u5668\u4E0A\uFF0C\u56FE\u6DE1\u5165\u65F6\u624D\u6709\u4E1C\u897F\u57AB\u5E95\u3002 */
    .cs-shot-thumb-btn{
      position:relative;flex:none;padding:0;border:none;background:var(--cs-skel-base);cursor:zoom-in;
      display:block;line-height:0;border-radius:4px;overflow:hidden;
    }
    .cs-shot-line{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px;color:var(--dsw-alias-label-secondary)}
    .cs-shot-line[data-empty="true"]{color:var(--dsw-alias-label-dimmed)}
    .cs-shot-dur{flex:none;font-size:11px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}
    .cs-shot-body{padding:2px 12px 12px;display:flex;flex-direction:column;gap:10px;animation:cs-rise .16s var(--ds-ease-in-out)}
    .cs-shot-err{
      padding:8px 10px;border-radius:9px;font-size:12px;line-height:19px;
      border:1px solid var(--dsw-alias-state-error-secondary);
      background:var(--dsw-alias-interactive-bg-hover-danger);
      color:var(--dsw-alias-state-error-primary);word-break:break-word;
    }
    .cs-shot-foot{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding-top:2px}
    .cs-shot-foot-right{margin-left:auto;display:flex;align-items:center;gap:4px}
    .cs-inline{display:flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-tertiary)}

    /* \u89D2\u8272 chip */
    .cs-chips{display:flex;align-items:center;gap:5px;flex-wrap:wrap}
    .cs-chip{
      height:24px;padding:0 9px;border-radius:12px;font:inherit;font-size:12px;cursor:pointer;
      border:1px solid var(--dsw-alias-border-l2);background:transparent;
      color:var(--dsw-alias-label-tertiary);transition:all .13s var(--ds-ease-in-out);
    }
    .cs-chip:hover{border-color:var(--dsw-alias-border-l4);color:var(--dsw-alias-label-primary)}
    .cs-chip[data-on="true"]{
      background:var(--dsw-alias-button-ghost-active-fill);
      border-color:var(--dsw-alias-button-ghost-active-border);
      color:var(--dsw-alias-label-primary);font-weight:500;
    }
    .cs-chip:disabled{cursor:not-allowed;opacity:.5}
    /* \u53EA\u8BFB chip\uFF08\u5267\u96C6\u9875\u91CC\u5C55\u793A\u7EE7\u627F\u6765\u7684\u73ED\u5E95\uFF09\uFF1A\u4E0D\u54CD\u5E94\u6307\u9488\uFF0C\u5E26\u4E00\u5F20\u5C0F\u5B9A\u5986\u5934\u50CF\u3002 */
    .cs-chip[data-static="true"]{
      display:inline-flex;align-items:center;gap:5px;padding-left:4px;cursor:default;
      background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-secondary);
    }
    /* \u5E95\u8272\u4E0D\u662F\u88C5\u9970\uFF1A\u6CA1\u6709\u5B83\uFF0C\u5B9A\u5986\u56FE\u5230\u9F50\u4E4B\u524D\u8FD9\u91CC\u662F\u4E2A 16px \u7684\u7A7A\u6D1E\uFF0C\u4E00\u6392 chip \u4F1A
       \u5148\u584C\u4E00\u5757\u518D\u8865\u4E0A\u3002\u7ED9\u4E2A\u5360\u4F4D\u7070\uFF0C\u56FE\u6DE1\u5165\u65F6\u4F4D\u7F6E\u65E9\u5C31\u5360\u597D\u4E86\u3002 */
    .cs-chip-face{width:16px;height:16px;border-radius:50%;object-fit:cover;display:block;background:var(--cs-skel-base)}

    /* \u5E95\u90E8\u52A8\u4F5C\u6761 */
    .cs-dock{
      flex:none;display:flex;align-items:center;gap:10px;
      padding:10px 24px;border-top:1px solid var(--dsw-alias-border-l1);
      background:var(--dsw-alias-bg-base);
    }
    .cs-dock-inner{max-width:880px;width:100%;margin:0 auto;display:flex;align-items:center;gap:10px}
    .cs-dock-meta{flex:1;min-width:0;display:flex;align-items:center;gap:8px;font-size:12px;color:var(--dsw-alias-label-tertiary)}
    .cs-dock-msg{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
    .cs-dock-saved{
      display:inline-flex;align-items:center;gap:3px;flex:none;
      font-size:12px;color:var(--dsw-alias-label-caption);
    }
    /* \u6E05\u6670\u5EA6\u9009\u62E9\u5668\uFF1A\u5750\u5728\u300C\u4FDD\u5B58\u672C\u96C6\u300D\u5DE6\u8FB9\uFF0C\u8BA9\u4EBA\u5728\u70B9\u751F\u6210\u4E4B\u524D\u5C31\u770B\u89C1\u81EA\u5DF1\u5728\u82B1\u54EA\u4E00\u6863\u7684\u94B1\u3002 */
    .cs-dock-select{
      display:inline-flex;align-items:center;gap:6px;flex:none;
      font-size:12px;color:var(--dsw-alias-label-tertiary);
    }
    .cs-dock-select select{
      font:inherit;color:var(--dsw-alias-label-primary);
      background:var(--dsw-alias-bg-base);
      border:1px solid var(--dsw-alias-border-l1);border-radius:6px;
      padding:4px 6px;cursor:pointer;
    }
    .cs-dock-select select:disabled{cursor:not-allowed;opacity:.5}

    /* \u5B9A\u5986\u5931\u8D25\u7684\u539F\u56E0\u6574\u884C\u5199\u51FA\u6765\u2014\u2014\u7528\u6237\u8981\u7167\u7740\u5B83\u6539\u5916\u8C8C\u63CF\u8FF0\uFF0C\u85CF\u5728 title \u91CC\u6CA1\u7528\u3002 */
    .cs-char-err{
      margin:-4px 0 8px 0;padding:8px 10px;
      font-size:12px;line-height:1.6;
      color:var(--dsw-alias-state-error-primary);
      background:var(--dsw-alias-state-error-bg, transparent);
      border:1px solid var(--dsw-alias-state-error-primary);
      border-radius:8px;
      word-break:break-word;
    }

    /* \u2500\u2500 \u53F3\u680F\uFF1A\u9884\u89C8\u4E0E\u8FDB\u5EA6 \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500 */
    .cs-aside{
      min-width:0;display:flex;flex-direction:column;overflow:hidden;
      border-left:1px solid var(--dsw-alias-border-l1);
      background:var(--dsw-specific-sidebar-fill);
    }
    .cs-aside-head{
      flex:none;display:flex;align-items:center;gap:8px;height:44px;padding:0 10px 0 16px;
      border-bottom:1px solid var(--dsw-alias-border-l1);
    }
    .cs-aside-title{flex:1;font-size:12px;font-weight:600;letter-spacing:.03em;color:var(--dsw-alias-label-tertiary)}
    .cs-aside-scroll{flex:1;min-height:0;overflow-y:auto;padding:14px}
    .cs-aside-sec{margin-bottom:16px}
    .cs-aside-sec:last-child{margin-bottom:0}
    .cs-aside-sec-title{
      display:flex;align-items:center;gap:6px;margin-bottom:8px;
      font-size:11px;font-weight:600;letter-spacing:.04em;color:var(--dsw-alias-label-caption);
    }

    /* \u9636\u6BB5\u8FDB\u5EA6\u6761 */
    .cs-stages{display:flex;align-items:flex-start;margin:2px 0 4px}
    .cs-stage{position:relative;flex:1;display:flex;flex-direction:column;align-items:center;gap:5px}
    .cs-stage::before,.cs-stage::after{
      content:"";position:absolute;top:4px;height:2px;background:var(--dsw-alias-border-l2);
    }
    .cs-stage::before{left:0;right:50%}
    .cs-stage::after{left:50%;right:0}
    .cs-stage:first-child::before,.cs-stage:last-child::after{display:none}
    .cs-stage[data-state="done"]::before,.cs-stage[data-state="done"]::after,
    .cs-stage[data-state="active"]::before{background:var(--dsw-alias-state-success-primary)}
    .cs-stage-dot{
      position:relative;z-index:1;width:10px;height:10px;border-radius:50%;
      background:var(--dsw-alias-border-l4);
      box-shadow:0 0 0 3px var(--dsw-specific-sidebar-fill);
    }
    .cs-stage[data-state="done"] .cs-stage-dot{background:var(--dsw-alias-state-success-primary)}
    .cs-stage[data-state="active"] .cs-stage-dot{background:var(--dsw-alias-state-business-primary);animation:cs-pulse 1.3s ease-in-out infinite}
    .cs-stage[data-state="error"] .cs-stage-dot{background:var(--dsw-alias-state-error-primary)}
    .cs-stage-label{font-size:10px;line-height:14px;color:var(--dsw-alias-label-caption);white-space:nowrap}
    .cs-stage[data-state="active"] .cs-stage-label{color:var(--dsw-alias-state-business-primary);font-weight:600}
    .cs-stage[data-state="done"] .cs-stage-label{color:var(--dsw-alias-label-tertiary)}
    .cs-stage[data-state="error"] .cs-stage-label{color:var(--dsw-alias-state-error-primary);font-weight:600}

    .cs-runcard{
      border:1px solid var(--dsw-alias-border-l2);border-radius:12px;padding:12px;
      background:var(--dsw-alias-bg-layer-1);
    }
    .cs-runcard-top{display:flex;align-items:center;gap:8px;margin-bottom:10px}
    .cs-runcard-msg{font-size:12px;line-height:18px;color:var(--dsw-alias-label-tertiary);word-break:break-word}

    /* \u5206\u955C\u7F29\u7565\u7F51\u683C */
    .cs-cells{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
    .cs-cell{
      position:relative;aspect-ratio:9/16;border-radius:9px;overflow:hidden;
      border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-module-platform);
    }
    .cs-cell img{width:100%;height:100%;object-fit:cover;display:block}
    /* \u56FE\u8FD8\u5728\u4E0B\u8F7D\u65F6\uFF0C\u683C\u5B50\u5E95\u4E0B\u90A3\u5C42\u9AA8\u67B6\u7EE7\u7EED\u626B\u2014\u2014\u56FE\u6DE1\u5165\u540E\u81EA\u7136\u628A\u5B83\u76D6\u4F4F\u3002 */
    .cs-cell-open:has(img[data-load="loading"]){background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);background-size:400% 100%;animation:cs-shimmer 1.5s ease infinite}
    /* \u56FE\u6302\u4E86\uFF08\u5916\u94FE\u8FC7\u671F / media \u8DEF\u7531\u53D6\u4E0D\u5230\uFF09\uFF1A\u522B\u9732\u4E00\u4E2A\u7834\u56FE\u56FE\u6807\uFF0C\u7ED9\u4E00\u53E5\u4EBA\u8BDD\u3002 */
    .cs-cell-broken{
      position:absolute;inset:0;display:grid;place-items:center;padding:6px;text-align:center;
      font-size:10px;line-height:14px;color:var(--dsw-alias-state-warn-label);
      background:var(--dsw-alias-state-warn-tertiary);
    }
    /* \u6574\u683C\u5C31\u662F"\u770B\u5927\u56FE"\u7684\u6309\u94AE\uFF1B\u64AD\u653E\u94AE\u662F\u53F3\u4E0A\u89D2\u6807\uFF0C\u4E24\u8005\u4E0D\u62A2\u70B9\u51FB\u3002 */
    .cs-cell-open{position:absolute;inset:0;padding:0;border:none;background:none;cursor:zoom-in;display:block}
    .cs-cell-open:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}

    /* \u2500\u2500 \u60AC\u6D6E\u7684\u5C0F\u773C\u775B\uFF1A\u544A\u8BC9\u4F60"\u8FD9\u5F20\u56FE\u70B9\u5F97\u5F00" \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
       \u8D34\u5728\u6BCF\u4E2A\u53EF\u70B9\u56FE\u7247\u6309\u94AE\u5185\u90E8\uFF0C\u9ED8\u8BA4\u900F\u660E\uFF0C\u7236\u6309\u94AE hover / \u952E\u76D8\u805A\u7126\u65F6\u6DE1\u5165\u3002
       \u538B\u4E00\u5C42\u534A\u900F\u660E\u9ED1\uFF0C\u65E2\u8BA9\u767D\u8272\u56FE\u6807\u5728\u6D45\u8272\u753B\u9762\u4E0A\u4E5F\u770B\u5F97\u6E05\uFF0C\u53C8\u6697\u793A"\u8FDB\u5165\u67E5\u770B"\u3002 */
    .cs-eye{
      position:absolute;inset:0;display:grid;place-items:center;
      color:#fff;background:rgba(0,0,0,.34);
      opacity:0;transition:opacity .14s var(--ds-ease-in-out);pointer-events:none;
    }
    .cs-eye > svg{
      filter:drop-shadow(0 1px 2px rgba(0,0,0,.5));
      transform:scale(.82);transition:transform .14s var(--ds-ease-in-out);
    }
    button:hover > .cs-eye,button:focus-visible > .cs-eye{opacity:1}
    button:hover > .cs-eye > svg,button:focus-visible > .cs-eye > svg{transform:scale(1)}
    @media (prefers-reduced-motion:reduce){.cs-eye,.cs-eye > svg{transition:none}}
    .cs-cell[data-tone="err"]{border-color:var(--dsw-alias-state-error-primary)}
    /* \u5DF2\u6807\u8BB0\u91CD\u505A\uFF1A\u8DDF"\u4ECE\u6CA1\u751F\u6210\u8FC7"\u7684\u7A7A\u683C\u5B50\u8981\u4E00\u773C\u5206\u5F00\u2014\u2014\u865A\u7EBF\u6362\u6210\u7425\u73C0\u8272\u5B9E\u7EBF\u3002 */
    .cs-cell[data-tone="warn"]{border-color:var(--dsw-alias-state-warn-primary);background:var(--dsw-alias-state-warn-tertiary)}
    .cs-cell-empty[data-tone="warn"]{color:var(--dsw-alias-state-warn-label);font-weight:600}
    .cs-cell-skel{position:absolute;inset:0;background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);background-size:400% 100%;animation:cs-shimmer 1.5s ease infinite}
    .cs-cell-idx{
      position:absolute;top:5px;left:5px;height:16px;padding:0 5px;border-radius:5px;
      display:inline-flex;align-items:center;font-size:10px;font-weight:600;
      font-variant-numeric:tabular-nums;color:#fff;background:rgba(0,0,0,.5);
      -webkit-backdrop-filter:blur(4px);backdrop-filter:blur(4px);
    }
    .cs-cell-foot{
      position:absolute;left:0;right:0;bottom:0;padding:3px 5px;font-size:9px;line-height:12px;
      color:#fff;background:linear-gradient(transparent,rgba(0,0,0,.62));
      overflow:hidden;text-overflow:ellipsis;white-space:nowrap;
    }
    .cs-cell-retry{
      position:absolute;left:0;right:0;bottom:0;height:22px;border:none;
      display:inline-flex;align-items:center;justify-content:center;
      font:inherit;font-size:10px;font-weight:600;cursor:pointer;
      background:var(--dsw-alias-state-error-primary);color:var(--dsw-static-neutral-00);
    }
    .cs-cell-retry:disabled{opacity:.6;cursor:progress}
    .cs-cell-empty{position:absolute;inset:0;display:grid;place-items:center;font-size:10px;color:var(--dsw-alias-label-caption)}
    /* \u51FA\u7247\u6210\u529F\u7684\u955C\uFF1A\u4E2D\u95F4\u4E00\u4E2A\u534A\u900F\u660E\u64AD\u653E\u94AE\uFF0C\u70B9\u5F00\u770B\u8FD9\u4E00\u6BB5 */
    /* \u51FA\u7247\u6210\u529F\u7684\u955C\uFF1A\u53F3\u4E0A\u89D2\u4E00\u4E2A\u64AD\u653E\u89D2\u6807\u3002
       \u4EE5\u524D\u5B83\u662F\u76D6\u6EE1\u6574\u683C\u7684\u906E\u7F69\uFF0C\u7B49\u4E8E\u628A"\u770B\u5927\u56FE"\u7684\u70B9\u51FB\u533A\u6574\u5757\u5403\u6389\uFF1B\u7F29\u6210\u89D2\u6807\u540E
       \u683C\u5B50\u4E2D\u95F4\u5F52"\u770B\u5927\u56FE"\uFF0C\u89D2\u6807\u5F52"\u770B\u89C6\u9891"\uFF0C\u5404\u7BA1\u5404\u7684\u3002\u89D2\u6807\u5E38\u9A7B\u4E0D\u9690\u85CF\u2014\u2014
       \u54EA\u51E0\u955C\u5DF2\u7ECF\u51FA\u7247\uFF0C\u4E0D\u8BE5\u975E\u5F97 hover \u624D\u77E5\u9053\u3002 */
    .cs-cell-play{
      position:absolute;top:4px;right:4px;z-index:2;width:22px;height:22px;
      display:grid;place-items:center;border:none;padding:0;border-radius:50%;cursor:pointer;
      background:rgba(0,0,0,.55);color:#fff;
      -webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px);
      transition:background .13s var(--ds-ease-in-out),transform .13s var(--ds-ease-in-out);
    }
    .cs-cell-play:hover,.cs-cell-play:focus-visible{background:rgba(0,0,0,.8);transform:scale(1.08)}

    /* \u4EA4\u4ED8\u7269 */
    /* \u89C6\u9891\u6BB5\uFF1A\u4E00\u884C\u4E00\u6BB5\uFF0C\u4E24\u7AEF\u662F\u5B83\u7684\u9996\u5E27\u548C\u5C3E\u5E27\uFF0C\u4E2D\u95F4\u4E00\u4E2A\u7BAD\u5934\u2014\u2014
       "N \u5F20\u56FE\u8FDE\u51FA N-1 \u6BB5"\u8FD9\u4EF6\u4E8B\u9760\u5217\u8868\u672C\u8EAB\u8BF4\u6E05\u695A\uFF0C\u4E0D\u9760\u6587\u5B57\u89E3\u91CA\u3002 */
    .cs-segs{display:flex;flex-direction:column;gap:6px}
    .cs-seg-row{
      display:flex;align-items:center;gap:8px;padding:6px 8px;border-radius:10px;
      border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);
    }
    .cs-seg-row[data-tone="err"]{border-color:var(--dsw-alias-state-error-secondary)}
    .cs-seg-row[data-tone="ok"]{border-color:var(--dsw-alias-state-success-secondary)}
    .cs-seg-pair{flex:none;display:flex;align-items:center;gap:3px}
    .cs-seg-pair img,.cs-seg-pair i{
      width:22px;height:39px;border-radius:4px;object-fit:cover;display:block;
      background:var(--dsw-alias-bg-module-platform);
    }
    .cs-seg-thumb{
      position:relative;padding:0;border:none;background:var(--cs-skel-base);cursor:zoom-in;
      display:block;line-height:0;border-radius:4px;overflow:hidden;
    }
    .cs-seg-arrow{font-size:10px;color:var(--dsw-alias-label-caption)}
    .cs-seg-body{flex:1;min-width:0;display:flex;flex-direction:column;gap:1px}
    .cs-seg-label{font-size:12px;font-weight:600;font-variant-numeric:tabular-nums}
    .cs-seg-sub{font-size:10px;color:var(--dsw-alias-label-caption);font-variant-numeric:tabular-nums}
    .cs-seg-btn{
      flex:none;display:inline-flex;align-items:center;gap:3px;height:24px;padding:0 9px;
      border:1px solid var(--dsw-alias-border-l2);border-radius:12px;background:transparent;
      font:inherit;font-size:11px;color:var(--dsw-alias-label-primary);cursor:pointer;
      transition:background .13s,border-color .13s;
    }
    .cs-seg-btn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);border-color:var(--dsw-alias-border-l4)}
    .cs-seg-btn:disabled{opacity:.5;cursor:progress}
    .cs-seg-btn-err{color:var(--dsw-alias-state-error-primary);border-color:var(--dsw-alias-state-error-secondary)}
    .cs-seg-btn-err:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}

    .cs-deliver{display:flex;flex-direction:column;gap:6px}
    .cs-deliver-row{
      display:flex;align-items:flex-start;gap:8px;padding:9px 10px;border-radius:10px;
      border:1px solid var(--dsw-alias-border-l2);background:var(--dsw-alias-bg-layer-1);font-size:12px;line-height:18px;
    }
    .cs-deliver-body{min-width:0;flex:1}
    .cs-deliver-k{font-weight:600;margin-bottom:2px}
    .cs-deliver-v{color:var(--dsw-alias-label-tertiary);word-break:break-all;font-family:var(--ds-font-family-code);font-size:11px}
    .cs-deliver-video{width:100%;border-radius:9px;background:#000;display:block;margin:6px 0}
    .cs-deliver-actions{display:flex;align-items:center;gap:4px;margin-bottom:6px}
    /* \u5927\u56FE\u67E5\u770B\u5668\uFF1A\u7AD6\u5C4F\u7D20\u6750\u4E3A\u4E3B\uFF0C\u6240\u4EE5\u7ED9\u9AD8\u5EA6\u8BA9\u8DEF\u3001\u5BBD\u5EA6\u6536\u7A84 */
    .cs-viewer-dialog{width:min(560px,92vw)}
    .cs-viewer{display:flex;flex-direction:column;gap:10px;align-items:center}
    .cs-viewer img,.cs-viewer video{
      max-width:100%;max-height:64vh;border-radius:12px;background:#000;display:block;object-fit:contain;
    }
    /* \u5A92\u4F53\u4F4D\uFF1A\u56FE/\u89C6\u9891\u8FD8\u6CA1\u5230\u65F6\u5148\u5360\u4F4F\u8FD9\u5757\u5730\u65B9\uFF0C\u5F39\u7A97\u4E0D\u4F1A\u5148\u584C\u6210\u4E00\u6761\u518D\u8DF3\u5F00\u3002
       9:16 \u662F\u5206\u955C\u7684\u56FA\u6709\u6BD4\u4F8B\uFF0C\u6210\u7247\u548C\u89C6\u9891\u6BB5\u4E5F\u90FD\u662F\u7AD6\u7684\u3002 */
    .cs-viewer-stage{position:relative;width:100%;display:flex;justify-content:center;min-height:200px}
    .cs-viewer-busy{
      position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;
      border-radius:12px;background:var(--cs-skel-base);
      font-size:12px;color:var(--dsw-alias-label-tertiary);
    }
    .cs-viewer-caption{
      width:100%;font-size:13px;line-height:20px;color:var(--dsw-alias-label-secondary);
      text-align:center;word-break:break-word;
    }
    .cs-viewer-nav{display:flex;align-items:center;gap:10px}
    .cs-viewer-count{font-size:12px;color:var(--dsw-alias-label-tertiary);font-variant-numeric:tabular-nums;min-width:48px;text-align:center}
    .cs-link{color:var(--dsw-alias-state-business-primary);text-decoration:none}
    .cs-link:hover{text-decoration:underline}

    /* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 \u9AA8\u67B6\u5C4F \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
       \u4E00\u5957\u5F62\u72B6\uFF0C\u56DB\u4E2A\u5C3A\u7801\u3002\u539F\u6765\u53EA\u6709"\u4E2D\u680F\u4E09\u5927\u5757"\u8FD9\u4E00\u79CD\uFF0C\u4E8E\u662F\u5DE6\u680F\u3001\u53F3\u680F\u3001\u5206\u96C6
       \u5217\u8868\u8FD9\u4E9B\u540C\u6837\u8981\u7B49\u7F51\u7EDC\u7684\u5730\u65B9\u53EA\u80FD\u5E72\u7B49\u7740\u2014\u2014\u751A\u81F3\u5148\u95EA\u4E00\u5C4F"\u8FD8\u6CA1\u6709\u2026"\u7684\u7A7A\u6001\u3002
       \u6BCF\u5904\u5217\u8868\u5404\u81EA\u590D\u5236\u4E00\u904D\u7070\u6761\u7684\u5199\u6CD5\u5BB9\u6613\u8D70\u5F62\uFF0C\u6240\u4EE5\u7EDF\u4E00\u6536\u5728 .cs-skel \u4E0B\uFF0C
       \u7531 data-shape \u9009\u5F62\u72B6\uFF0C\u6761\u6570\u7531\u8C03\u7528\u65B9\u7ED9\u3002 */
    .cs-skel{display:flex;flex-direction:column;gap:14px}
    .cs-skel i{
      display:block;border-radius:14px;height:64px;
      background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);
      background-size:400% 100%;animation:cs-shimmer 1.5s ease infinite;
    }

    /* card\uFF1A\u4E2D\u680F\u90A3\u4E09\u5F20\u5927\u5361\u7684\u4F4D\u7F6E\u3002\u9AD8\u5EA6\u9519\u843D\uFF0C\u770B\u7740\u624D\u50CF"\u5185\u5BB9"\u800C\u4E0D\u662F\u4E09\u6839\u4E00\u6837\u7684\u68CD\u3002 */
    .cs-skel[data-shape="card"] i:nth-child(3n+1){height:150px}
    .cs-skel[data-shape="card"] i:nth-child(3n+2){height:210px}
    .cs-skel[data-shape="card"] i:nth-child(3n+3){height:260px}

    /* rail\uFF1A\u5DE6\u680F\u5BFC\u822A\u884C\uFF0C\u4E0E .cs-proj-row \u540C\u9AD8\u540C\u5706\u89D2\uFF0C\u6570\u636E\u5230\u4E86\u4E0D\u4F1A\u8DF3\u7248\u3002 */
    .cs-skel[data-shape="rail"]{gap:5px;padding:2px 0}
    .cs-skel[data-shape="rail"] i{height:34px;border-radius:10px}
    /* \u6BCF\u9694\u51E0\u884C\u7F29\u4E00\u70B9\u5BBD\uFF1A\u5267\u540D\u957F\u77ED\u672C\u6765\u5C31\u53C2\u5DEE\uFF0C\u7B49\u5BBD\u7684\u4E00\u5217\u7070\u6761\u50CF\u8FDB\u5EA6\u6761\u4E0D\u50CF\u5217\u8868\u3002 */
    .cs-skel[data-shape="rail"] i:nth-child(3n+2){width:76%}
    .cs-skel[data-shape="rail"] i:nth-child(3n+3){width:88%}

    /* row\uFF1A\u5361\u7247\u5185\u7684\u5217\u8868\u884C\uFF08\u5206\u96C6\u3001\u73ED\u5E95\uFF09\uFF0C\u4E0E .cs-eprow / .cs-char \u540C\u9AD8\u3002 */
    .cs-skel[data-shape="row"]{gap:8px}
    .cs-skel[data-shape="row"] i{height:52px;border-radius:10px}

    /* line\uFF1A\u4E00\u884C\u6587\u5B57\u7684\u5360\u4F4D\uFF0C\u7528\u5728\u6807\u9898/\u8BF4\u660E\u8FD9\u79CD\u7EC6\u957F\u7684\u5730\u65B9\u3002 */
    .cs-skel[data-shape="line"]{gap:7px}
    .cs-skel[data-shape="line"] i{height:13px;border-radius:5px}
    .cs-skel[data-shape="line"] i:nth-child(2n){width:62%}

    /* cells\uFF1A\u53F3\u680F 9:16 \u7F29\u7565\u683C\uFF0C\u8DDF .cs-cells \u7528\u540C\u4E00\u5957\u7F51\u683C\uFF0C\u5360\u4F4D\u4E0D\u4F1A\u9519\u4F4D\u3002 */
    .cs-skel[data-shape="cells"]{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px}
    .cs-skel[data-shape="cells"] i{height:auto;aspect-ratio:9/16;border-radius:9px}

    .cs-empty{
      display:flex;flex-direction:column;align-items:center;gap:8px;
      padding:36px 16px;text-align:center;font-size:12px;line-height:19px;color:var(--dsw-alias-label-caption);
    }

    /* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 \u6A21\u5F0F\u5207\u6362\uFF08\u5BF9\u8BDD \u27F7 \u77ED\u5267\u5DE5\u573A\uFF09\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */
    .cs-seg{
      display:inline-flex;align-items:center;gap:2px;flex:none;padding:2px;
      border:1px solid transparent;border-radius:16px;
      background:var(--dsw-alias-bg-module-platform);
    }
    .cs-seg-btn{
      display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 11px;
      border:none;border-radius:14px;background:transparent;font:inherit;font-size:13px;font-weight:500;
      color:var(--dsw-alias-label-tertiary);cursor:pointer;white-space:nowrap;
      transition:color .15s var(--ds-ease-in-out),background .15s var(--ds-ease-in-out),box-shadow .15s var(--ds-ease-in-out);
    }
    .cs-seg-btn:hover{color:var(--dsw-alias-label-primary)}
    .cs-seg-btn[data-on="true"]{
      background:var(--dsw-alias-button-floating-fill);
      color:var(--dsw-alias-label-primary);
      box-shadow:var(--dsw-shadow-lv1);
      cursor:default;
    }
    .cs-seg-float{
      position:absolute;top:11px;right:16px;
      border-color:var(--dsw-alias-border-l2);
      box-shadow:var(--dsw-shadow-lv2);
      animation:cs-fade .2s var(--ds-ease-in-out);
    }

    /* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 \u901A\u7528\u5C0F\u4EF6 \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */
    .cs-iconbtn{
      display:inline-grid;place-items:center;flex:none;width:28px;height:28px;padding:0;
      border:none;border-radius:8px;background:transparent;cursor:pointer;
      color:var(--dsw-alias-label-tertiary);transition:background .13s,color .13s;
    }
    .cs-iconbtn:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
    .cs-iconbtn:disabled{opacity:.4;cursor:not-allowed}
    .cs-btn-danger{color:var(--dsw-alias-state-error-primary)}
    .cs-btn-danger:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover-danger)}
    /* \u786E\u8BA4\u5F39\u7A97\u91CC\u7684\u7834\u574F\u6027\u4E3B\u6309\u94AE\u3002primitives \u7684 Button \u6CA1\u6709 danger \u53D8\u4F53\uFF0C\u8FD9\u91CC
       \u8986\u76D6 primary \u7684\u586B\u5145\u8272\uFF1B\u672C\u8868\u5728 <head> \u91CC\u6392\u5728 shell \u6837\u5F0F\u4E4B\u540E\uFF0C\u540C\u7279\u5F02\u5EA6\u540E\u6765\u5C45\u4E0A\u3002 */
    .cs-btn-confirm-danger{background:var(--dsw-alias-state-error-primary);color:var(--dsw-static-neutral-00)}
    .cs-btn-confirm-danger:hover:not(:disabled){background:var(--dsw-alias-state-error-secondary)}
    .cs-spin{display:inline-block;animation:cs-spin 1s linear infinite}
    .cs-grow{flex:1}
    /* \u5371\u9669\u533A\uFF1A\u4E0D\u53EF\u9006\u64CD\u4F5C\u5355\u72EC\u4E00\u5F20\u5361\uFF0C\u8BF4\u6E05\u540E\u679C\u518D\u7ED9\u6309\u94AE\u3002 */
    .cs-danger{display:flex;align-items:center;gap:16px}
    .cs-danger-body{flex:1;min-width:0}
    .cs-danger-title{font-size:13px;font-weight:600;margin-bottom:2px;color:var(--dsw-alias-state-error-primary)}

    .cs-alert{
      display:flex;gap:10px;align-items:flex-start;padding:14px 16px;border-radius:12px;
      border:1px solid var(--dsw-alias-state-warn-secondary);background:var(--dsw-alias-state-warn-tertiary);
      color:var(--dsw-alias-state-warn-label);font-size:13px;line-height:20px;
    }
    .cs-code{font-family:var(--ds-font-family-code);font-size:12px;word-break:break-all}

    /* \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 \u9996\u5C4F\uFF1A\u6309\u4F4F\u300C\u9009\u62E9\u5DE5\u4F5C\u533A\u300D\u90A3\u4E00\u4E0B \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550 */
    /* \u6807\u8BB0\u7531\u63D2\u4EF6 apply \u540C\u6B65\u6253\u5728 <html> \u4E0A\uFF0C\u4F1A\u8BDD\u5C31\u4F4D\u6216\u4E09\u79D2\u515C\u5E95\u540E\u64A4\u6389\u3002\u4E3A\u4EC0\u4E48\u8981
       \u6309\u3001\u4E3A\u4EC0\u4E48\u7528 CSS \u800C\u4E0D\u662F\u63D2\u69FD\u7EC4\u4EF6\u3001\u4E3A\u4EC0\u4E48\u5FC5\u987B\u6709\u515C\u5E95\uFF0C\u5168\u90E8\u89C1 heroBoot.ts\u3002
       \u8FD9\u91CC\u53EA\u89E3\u91CA\u9009\u62E9\u5668\uFF1AheroWorkspaceRow / cardWorkspaceTrigger \u662F\u5B98\u65B9
       CSS module \u7684\u54C8\u5E0C\u7C7B\u540D\uFF08wSkVaW_\u2026 / uV2eYG_\u2026\uFF09\uFF0C\u54C8\u5E0C\u91CC\u4FDD\u7559\u4E86\u6E90\u7801\u7C7B\u540D\uFF0C
       \u6240\u4EE5\u7528\u5B50\u4E32\u5339\u914D\u2014\u2014\u5199\u6B7B\u6574\u4E32\u4F1A\u5728\u4E0B\u6B21\u6539\u7248\u65F6\u9759\u9ED8\u5931\u6548\u3002 */
    [data-cs-hero-boot] [class*="heroWorkspaceRow"]>button[class*="workspace"]{display:none}
    [data-cs-hero-boot] [class*="heroWorkspaceRow"]::before{
      content:'';display:block;width:104px;height:22px;border-radius:6px;
      background:linear-gradient(90deg,var(--cs-skel-base) 25%,var(--cs-skel-shine) 37%,var(--cs-skel-base) 63%);
      background-size:400% 100%;
      /* \u5148\u4EC0\u4E48\u90FD\u4E0D\u753B\u3002\u7EDD\u5927\u591A\u6570\u65F6\u5019\u6570\u636E\u5728\u534A\u79D2\u5185\u5C31\u5230\uFF0C\u90A3\u65F6\u6700\u597D\u7684\u52A0\u8F7D\u6307\u793A\u662F**\u6CA1\u6709
         \u52A0\u8F7D\u6307\u793A**\u2014\u2014\u95EA\u4E00\u4E0B\u9AA8\u67B6\u8DDF\u95EA\u4E00\u4E0B\u5360\u4F4D\u4E00\u6837\u662F\u95EA\u3002\u62D6\u8FC7 .45s \u624D\u7B97\u8FD9\u6B21\u662F\u6162\u7684\uFF0C
         \u90A3\u65F6\u5019\u753B\u51FA\u6765\u624D\u662F\u4FE1\u606F\u800C\u4E0D\u662F\u566A\u97F3\u3002 */
      opacity:0;
      animation:cs-shimmer 1.5s ease infinite,cs-hero-boot-in .18s var(--ds-ease-in-out) .45s forwards;
    }
    /* \u8F93\u5165\u6846\u90A3\u53E5\u300C\u9009\u62E9\u4E00\u4E2A\u5DE5\u4F5C\u533A\u5F00\u59CB\u300D\u540C\u6837\u5728\u6492\u8C0E\u3002\u6587\u5B57\u7559\u7740\uFF08\u8BFB\u5C4F\u4ECD\u62FF\u5F97\u5230\uFF0C
       \u800C\u4E14\u5B83\u5728\u8BED\u4E49\u4E0A\u6CA1\u9519\u2014\u2014\u53EA\u662F\u65F6\u673A\u4E0D\u5BF9\uFF09\uFF0C\u53EA\u662F\u4E0D\u663E\u793A\u3002inert \u6001\u7684\u8F93\u5165\u5361\u81EA\u5E26
       cardWorkspaceTrigger \u8FD9\u4E2A\u7C7B\uFF0C\u6BD4\u5339\u914D\u6587\u6848\u7A33\uFF1A\u6587\u6848\u6709\u4E2D\u82F1\u4E24\u4EFD\uFF0C\u8FD8\u4F1A\u968F\u7248\u672C\u6539\u3002

       \u4E24\u6761\u58F0\u660E\u7F3A\u4E00\u4E0D\u53EF\u3002\u5B98\u65B9\u90A3\u6761\u89C4\u5219\u662F
         .uV2eYG_input::placeholder{color:\u2026;-webkit-text-fill-color:\u2026}
       \u800C\u5728 Blink \u91CC -webkit-text-fill-color **\u538B\u8FC7** color\u2014\u2014\u53EA\u5199 color:transparent
       \u7684\u8BDD getComputedStyle \u4F1A\u5982\u5B9E\u62A5 transparent\uFF0C\u4F46\u5C4F\u5E55\u4E0A\u90A3\u884C\u5B57\u7EB9\u4E1D\u4E0D\u52A8\u3002 */
    [data-cs-hero-boot] [class*="cardWorkspaceTrigger"] textarea::placeholder{
      color:transparent;-webkit-text-fill-color:transparent;
    }
    @keyframes cs-hero-boot-in{to{opacity:1}}
    @media (prefers-reduced-motion:reduce){
      /* \u8FD9\u6761\u9AA8\u67B6\u53EA\u6D3B\u51E0\u767E\u6BEB\u79D2\uFF0C\u9759\u6B62\u5C31\u591F\uFF0C\u4E0D\u5FC5\u50CF .cs-root \u91CC\u90A3\u6837\u6362\u6210\u547C\u5438\u3002 */
      [data-cs-hero-boot] [class*="heroWorkspaceRow"]::before{
        animation:cs-hero-boot-in .18s linear .45s forwards!important;
      }
    }

    /* \u2500\u2500 \u65B0\u5EFA\u5267\u76EE\u7684\u751F\u4EA7\u7EBF\u9009\u62E9 \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
       \u4E24\u5F20\u5361\u5E76\u6392\u3002\u7A84\u5C4F\u843D\u6210\u4E00\u5217\u2014\u2014\u5F39\u7A97\u5BBD\u5EA6\u7531 shell \u7684 Modal \u5B9A\uFF0C\u8FD9\u91CC\u4E0D\u786C\u6491\u3002
       \u989C\u8272\u5168\u8D70 --dsw-* \u4EE4\u724C\uFF0C\u4EAE\u6697\u4E3B\u9898\u81EA\u52A8\u8DDF\u968F\uFF08\u89C1\u672C\u6587\u4EF6\u5934\u7684\u7EA6\u5B9A\uFF09\u3002 */
    .cs-modepick { display: grid; grid-template-columns: 1fr 1fr; gap: 12px; }
    @media (max-width: 640px) { .cs-modepick { grid-template-columns: 1fr; } }

    .cs-modecard {
      display: flex; flex-direction: column; gap: 6px;
      padding: 14px; text-align: left; cursor: pointer;
      border: 1px solid var(--dsw-alias-border-l2);
      border-radius: 10px;
      background: var(--dsw-alias-bg-layer-1);
      color: inherit; font: inherit;
      transition: border-color .15s var(--ds-ease-in-out), background .15s var(--ds-ease-in-out);
    }
    .cs-modecard:hover:not([data-off="true"]) { border-color: var(--dsw-alias-border-l4); }
    .cs-modecard[data-sel="true"] {
      border-color: var(--dsw-alias-border-primary);
      background: var(--dsw-alias-interactive-bg-hover);
    }
    /* \u7981\u7528\u7684\u90A3\u5F20\u4ECD\u7136\u8BFB\u5F97\u5B8C\u2014\u2014\u5B83\u8981\u56DE\u7B54\u7684\u662F\u300C\u8FD9\u662F\u4EC0\u4E48\u3001\u4E3A\u4EC0\u4E48\u8FD8\u4E0D\u80FD\u9009\u300D\uFF0C
       \u538B\u5230\u770B\u4E0D\u6E05\u5C31\u7B49\u4E8E\u6CA1\u5199\u3002 */
    .cs-modecard[data-off="true"] { cursor: not-allowed; opacity: .62; }

    /* \u6807\u9898\u4E0D\u8BB8\u88AB\u5FBD\u6807\u6324\u65AD\u884C\uFF1A\u4E24\u884C\u7684\u300C\u753B / \u5E03\u300D\u6BD4\u4E0D\u5E26\u5FBD\u6807\u8FD8\u96BE\u770B\u3002
       \u5FBD\u6807\u81EA\u5DF1\u6362\u884C\u843D\u5230\u4E0B\u4E00\u884C\uFF0C\u6807\u9898\u6C38\u8FDC\u6574\u884C\u3002 */
    .cs-modecard-head { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
    .cs-modecard-title { font-size: 15px; font-weight: 600; white-space: nowrap; }
    .cs-modecard-soon {
      font-size: 11px; padding: 1px 6px; border-radius: 4px;
      border: 1px solid var(--dsw-alias-border-l3);
      color: var(--dsw-alias-text-3);
    }
    .cs-modecard-tag { font-size: 12.5px; color: var(--dsw-alias-text-2); }
    .cs-modecard-list { margin: 4px 0 0; padding-left: 16px; display: grid; gap: 3px; }
    .cs-modecard-list li { font-size: 12px; line-height: 1.5; color: var(--dsw-alias-text-2); }
    .cs-modecard-warn {
      font-size: 11px; line-height: 1.5; padding: 6px 8px; border-radius: 6px;
      background: var(--dsw-alias-bg-base); color: var(--dsw-alias-text-2);
    }
    .cs-modecard-engine {
      margin-top: auto; padding-top: 8px; font-size: 11px;
      color: var(--dsw-alias-text-3); font-family: var(--ds-font-family-code);
    }

    /* \u5267\u76EE\u6811\u4E0A\u7684\u753B\u5E03\u6807\u3002\u8868\u5355\u5F0F\u4E0D\u6302\u6807\u2014\u2014\u5B83\u662F\u7EDD\u5927\u591A\u6570\uFF0C\u6BCF\u884C\u6302\u4E00\u4E2A\u53EA\u662F\u566A\u58F0\u3002 */
    .cs-proj-mode {
      flex: none; font-size: 10.5px; line-height: 1; padding: 2px 5px;
      border-radius: 4px; border: 1px solid var(--dsw-alias-border-primary);
      color: var(--dsw-alias-brand-primary);
    }


    /* \u2500\u2500 \u753B\u5E03\uFF08\u80F6\u7247\u53F0\uFF09\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
       \u4E00\u955C\u4E00\u5217 \xD7 \u4E00\u7C7B\u4EA7\u7269\u4E00\u6CF3\u9053\u3002\u5217\u5BBD\u56FA\u5B9A\u3001\u6A2A\u5411\u6EDA\u52A8\u2014\u2014\u5217\u5BBD\u968F\u955C\u6570\u53D8\u7684\u8BDD\uFF0C
       \u540C\u4E00\u90E8\u5267\u4E0D\u540C\u96C6\u7684\u683C\u5B50\u5927\u5C0F\u4F1A\u4E0D\u4E00\u6837\uFF0C\u626B\u4E00\u773C\u6BD4\u4E0D\u51FA\u6765\u3002 */
    .cs-film { display: flex; flex-direction: column; gap: 12px; min-height: 0; }

    .cs-film-head { display: flex; align-items: baseline; gap: 12px; flex-wrap: wrap; }
    .cs-film-title { font-size: 16px; font-weight: 600; }
    .cs-film-ep {
      margin-left: 8px; font-size: 12px; font-weight: 400;
      color: var(--dsw-alias-text-2);
    }
    .cs-film-stat {
      margin-left: auto; font-size: 12px; color: var(--dsw-alias-text-3);
      font-family: var(--ds-font-family-code);
    }

    /* \u73ED\u5E95\u6A2A\u5728\u6700\u4E0A\u9762\u3001\u4E0D\u5C5E\u4E8E\u4EFB\u4F55\u4E00\u5217\uFF1A\u5B9A\u5986\u56FE\u662F\u5168\u5267\u5171\u7528\u7684\uFF0C\u6302\u5230\u67D0\u4E00\u955C\u4E0B\u9762\u5C31\u9519\u4E86\u3002 */
    .cs-film-cast {
      display: flex; align-items: center; gap: 10px; flex-wrap: wrap;
      padding: 10px 12px; border-radius: 10px;
      background: var(--dsw-alias-bg-layer-1);
      border: 1px solid var(--dsw-alias-border-l2);
    }
    .cs-film-chip { display: flex; align-items: center; gap: 6px; }
    .cs-film-chip img {
      width: 30px; height: 30px; border-radius: 6px; object-fit: cover; cursor: zoom-in;
      border: 1px solid var(--dsw-alias-border-l2);
    }
    .cs-film-chip-blank {
      width: 30px; height: 30px; border-radius: 6px; display: grid; place-items: center;
      border: 1px dashed var(--dsw-alias-border-l3); color: var(--dsw-alias-text-3); font-size: 13px;
    }
    .cs-film-chip-name { font-size: 12.5px; }
    .cs-film-empty-inline { font-size: 12.5px; color: var(--dsw-alias-text-3); }

    .cs-film-scroll { overflow-x: auto; overflow-y: hidden; padding-bottom: 6px; }
    .cs-film-grid {
      display: grid;
      grid-template-columns: 56px repeat(var(--cs-film-cols), 132px);
      gap: 8px; align-items: start; width: max-content;
    }
    /* \u6CF3\u9053\u540D\u5B57\u8D34\u5728\u5DE6\u4FA7\uFF0C\u8DDF\u7740\u6A2A\u5411\u6EDA\u52A8\u4E00\u8D77\u8D70\u2014\u2014\u7C98\u4F4F\u53CD\u800C\u4F1A\u76D6\u4F4F\u7B2C\u4E00\u5217\u3002 */
    .cs-film-lane-name {
      font-size: 11.5px; color: var(--dsw-alias-text-3);
      padding-top: 8px; white-space: nowrap;
    }
    .cs-film-colhead {
      text-align: center; font-size: 12px; color: var(--dsw-alias-text-2);
      font-family: var(--ds-font-family-code);
    }

    .cs-film-cell { display: flex; flex-direction: column; gap: 4px; }
    /* \u672B\u955C\u6CA1\u6709\u89C6\u9891\u6BB5\uFF1A\u8FD9\u4E00\u683C**\u4E0D\u753B**\u800C\u4E0D\u662F\u753B\u4E2A\u7070\u7684\u3002
       \u300CN \u955C\u51FA N-1 \u6BB5\u300D\u8FD9\u6761\u89C4\u5219\u5728\u7F51\u683C\u4E0A\u5C31\u6B64\u81EA\u660E\uFF0C\u4E0D\u9700\u8981\u4E00\u53E5\u8BF4\u660E\u6587\u5B57\u3002 */
    .cs-film-cell-none { visibility: hidden; }

    .cs-film-thumb {
      position: relative; aspect-ratio: 9 / 16; border-radius: 8px; overflow: hidden;
      display: grid; place-items: center;
      border: 1px solid var(--dsw-alias-border-l2);
      background: var(--dsw-alias-bg-layer-1);
    }
    .cs-film-thumb[data-clickable="true"] { cursor: zoom-in; }
    .cs-film-thumb img, .cs-film-thumb video { width: 100%; height: 100%; object-fit: cover; }
    .cs-film-state { font-size: 11.5px; color: var(--dsw-alias-text-3); text-align: center; padding: 0 6px; }

    .cs-film-cell[data-state="done"]   .cs-film-thumb { border-color: var(--dsw-alias-border-primary); }
    .cs-film-cell[data-state="failed"] .cs-film-thumb { border-color: var(--dsw-alias-border-danger, #d98a8a); }
    .cs-film-cell[data-state="failed"] .cs-film-state { color: var(--dsw-alias-text-danger, #d98a8a); }
    /* blocked \u662F\u300C\u7B49 ComfyUI\u300D\u2014\u2014\u865A\u7EBF\u8FB9\u6846\uFF0C\u8DDF\u300C\u8DD1\u5931\u8D25\u4E86\u300D\u533A\u5206\u5F00\uFF1A
       \u4E00\u4E2A\u662F\u8FD8\u6CA1\u8F6E\u5230\u5B83\uFF0C\u4E00\u4E2A\u662F\u8BD5\u8FC7\u4E86\u4E0D\u884C\uFF0C\u6551\u6CD5\u5B8C\u5168\u4E0D\u540C\u3002 */
    .cs-film-cell[data-state="blocked"] .cs-film-thumb { border-style: dashed; }

    .cs-film-cap {
      font-size: 11px; color: var(--dsw-alias-text-3); text-align: center;
      overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
    }
    .cs-film-sub {
      font-size: 11.5px; line-height: 1.45; color: var(--dsw-alias-text-2);
      display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden;
    }
    .cs-film-dim { color: var(--dsw-alias-text-3); }

    .cs-film-blank {
      display: grid; gap: 10px; justify-items: center; text-align: center;
      padding: 40px 20px; border-radius: 12px;
      border: 1px dashed var(--dsw-alias-border-l3);
    }
    .cs-film-blank p { margin: 0; max-width: 380px; font-size: 12.5px; color: var(--dsw-alias-text-2); line-height: 1.6; }

    .cs-film-foot {
      display: flex; align-items: center; gap: 12px; flex-wrap: wrap;
      padding-top: 10px; border-top: 1px solid var(--dsw-alias-border-l2);
    }
    .cs-film-note { font-size: 12px; line-height: 1.6; color: var(--dsw-alias-text-2); max-width: 720px; }
    .cs-film-note code {
      font-family: var(--ds-font-family-code); font-size: 11.5px;
      padding: 1px 4px; border-radius: 4px; background: var(--dsw-alias-bg-base);
    }
    .cs-film-grow { flex: 1 1 auto; }

    `;
    function installStyles() {
      if (typeof document === "undefined") return () => {
      };
      const selector = `style[data-plugin-css=${JSON.stringify(TAG_ID)}]`;
      const existing = document.querySelector(selector);
      if (existing !== null) existing.remove();
      const tag = document.createElement("style");
      tag.dataset.plugin = "dsh-comic-studio";
      tag.dataset.pluginCss = TAG_ID;
      tag.textContent = STUDIO_CSS;
      document.head.appendChild(tag);
      return () => {
        tag.remove();
      };
    }

    // src/client/heroBoot.ts
    var FLAG = "data-cs-hero-boot";
    var GIVE_UP_MS = 3e3;
    function installHeroBoot(ctx) {
      if (typeof document === "undefined") return () => {
      };
      const root = document.documentElement;
      root.setAttribute(FLAG, "");
      let lifted = false;
      const lift = () => {
        if (lifted) return;
        lifted = true;
        root.removeAttribute(FLAG);
      };
      const timer = setTimeout(lift, GIVE_UP_MS);
      const fork = ctx.inject(["sessions"], (scope) => {
        const settle = () => {
          if (scope.sessions.list.getSnapshot().current === void 0) return;
          lift();
        };
        scope.effect(() => scope.sessions.list.subscribe(settle), "comic-studio: heroBoot");
        settle();
      });
      return () => {
        clearTimeout(timer);
        fork?.dispose?.();
        lift();
      };
    }

    // src/client/index.tsx
    var import_jsx_runtime14 = require("react/jsx-runtime");
    var name = "dsh-comic-studio";
    var inject = ["slots", "connection"];
    function apply(ctx) {
      console.log("[comic-studio client] loaded");
      ctx.effect(() => installStyles());
      ctx.effect(() => installHeroBoot(ctx));
      ctx.slots.inject("conversation.session.header.utilities", () => ctx.slots.register({
        name: "conversation.session.header.utilities",
        id: "comic-studio-mode",
        order: 100
      }, function HeaderModeSwitch() {
        React14.useEffect(() => {
          switchDock.acquire();
          return () => switchDock.release();
        }, []);
        return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(ModeSwitch, {});
      }));
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({
        name: "shell.overlay",
        id: "comic-studio-switch",
        order: 10
      }, function FloatingModeSwitch() {
        const open2 = useStudioOpen();
        const vacant = React14.useSyncExternalStore(switchDock.subscribe, switchDock.isVacant, () => true);
        if (open2 || !vacant) return null;
        return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(ModeSwitch, { floating: true });
      }));
      ctx.slots.inject("shell.overlay", () => ctx.slots.register({
        name: "shell.overlay",
        id: "comic-studio",
        order: 20
      }, function StudioOverlay() {
        const open2 = useStudioOpen();
        const api = React14.useMemo(() => makeStudioApi(ctx), []);
        if (!open2) return null;
        return /* @__PURE__ */ (0, import_jsx_runtime14.jsx)(StudioView, { api });
      }));
    }
return module.exports;
  },
});
//# sourceMappingURL=client.js.map
