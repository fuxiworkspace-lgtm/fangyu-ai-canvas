# openai.fit 调用说明

依据平台提供的《openai.fit 模型接入文档》（2026-12-25）。文本模型需要与型号对应分组的令牌。 所有请求使用当前渠道的 Bearer 密钥。通过 `GET /v1/models` 核对密钥可见的精确模型 ID，保留型号中的空格、大小写和后缀。

| 后台选项 | 请求 | 结果 |
| --- | --- | --- |
| 文本对话 | POST /v1/chat/completions | 普通对话读取 choices[].message.content，Agent 从消息中解析工具调用 |
| GPT 图片 | POST /v1/images/generations 或 /v1/images/edits | JSON 文生图；有参考图时提交编辑，读取 data 中的 URL 或 Base64 |
| Gemini 原生图片 | POST /v1beta/models/{model}:generateContent | 使用 contents.parts 和 generationConfig，读取 candidates 的图片内容 |
| 视频任务 | POST /v1/videos | 以任务 ID 查询 GET /v1/videos/{id}，完成后使用同一密钥下载 GET /v1/videos/{id}/content |

GPT 编辑按顺序发送多张原图，Flare Stable 和 Sunburst Stable 使用 JSON images[].image_url。Gemini 使用画幅和分辨率参数，每次一张。视频按型号匹配时长及参考字段；Seedance 指定型号使用 content，wan3.0-video 使用 media，常规型号使用 image_urls、video_urls 和 audio_urls。MiniMax H3-self 使用编号参考图，可灵 Girtab 使用首尾帧字段。 视频及音频参考需要上游可访问的链接。仅对支持首尾帧的型号启用相应输入模式。

按型号单独配置允许的时长、清晰度、画幅、参考数量与价格。读取目录和保存协议不会启动生成任务。本协议包不改变模型启停和售价。需要 Midjourney 四宫格工作流的型号使用独立的 MJ 接口。

<!-- YINGCE_MANIFEST_CONTRACT_START -->
## Manifest 完整接口定义

以下 JSON 与插件包内实际 `manifest.json` 逐字段一致，覆盖插件身份、权限、配置、鉴权、参数、校验、创建、Agent、查询、取消、结果下载、响应和 Agent 响应映射。`documentation` 字段的值就是当前完整文档；为避免文档在自身内部无限递归，JSON 中仅用等义占位文本表示正文。

```json
{
  "apiVersion": "yingce.plugin/v2",
  "id": "openai-fit",
  "name": "openai.fit 中转协议",
  "version": "1.0.1",
  "author": "FZ漫场",
  "description": "openai.fit 的文本对话、GPT 图片生成与编辑、Gemini 原生图片和异步视频任务。",
  "permissions": [
    "generation.run",
    "media.read"
  ],
  "configuration": {
    "fields": [
      {
        "name": "apiKey",
        "type": "secret",
        "label": "API Key",
        "required": true
      }
    ]
  },
  "contributes": {
    "providers": [
      {
        "id": "openai-fit-chat",
        "label": "openai.fit · 文本对话",
        "capabilities": [
          "text"
        ],
        "scopes": [
          "admin.system-channel",
          "user.custom-channel",
          "canvas",
          "creation",
          "agent"
        ],
        "baseUrl": "https://openai.fit",
        "requiresPublicMediaUrls": false,
        "auth": {
          "type": "bearer",
          "field": "apiKey"
        },
        "parameters": [
          {
            "name": "model",
            "type": "string",
            "required": true,
            "mapping": "model",
            "description": "上游模型 ID。"
          },
          {
            "name": "messages",
            "type": "message[]",
            "required": true,
            "mapping": "provider message container",
            "description": "包含历史消息和当前用户输入。"
          },
          {
            "name": "instructions",
            "type": "string",
            "required": false,
            "mapping": "system/instructions",
            "description": "系统指令。"
          },
          {
            "name": "temperature",
            "type": "number",
            "required": false,
            "mapping": "temperature",
            "description": "采样温度。"
          },
          {
            "name": "top_p",
            "type": "number",
            "required": false,
            "mapping": "top_p",
            "description": "核采样参数。"
          },
          {
            "name": "max_tokens",
            "type": "integer",
            "required": false,
            "mapping": "max_tokens/max_output_tokens",
            "description": "最大输出 token。"
          },
          {
            "name": "tools",
            "type": "array",
            "required": false,
            "mapping": "tools/toolConfig",
            "description": "工具定义。"
          },
          {
            "name": "tool_choice",
            "type": "object|string",
            "required": false,
            "mapping": "tool_choice",
            "description": "工具选择策略。"
          },
          {
            "name": "response_format",
            "type": "object",
            "required": false,
            "mapping": "response_format/text",
            "description": "结构化输出配置。"
          },
          {
            "name": "stream",
            "type": "boolean",
            "required": false,
            "mapping": "stream",
            "description": "流式开关；后台任务当前以最终响应归一。"
          }
        ],
        "create": {
          "method": "POST",
          "path": "/v1/chat/completions",
          "contentType": "application/json",
          "body": {
            "model": {
              "$ref": "request.model"
            },
            "messages": {
              "$ref": "request.messages"
            },
            "temperature": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.temperature"
              }
            },
            "top_p": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.top_p"
              }
            },
            "max_tokens": {
              "$omitEmpty": {
                "$coalesce": [
                  {
                    "$ref": "request.extra.max_tokens"
                  },
                  {
                    "$ref": "request.providerOptions.openai-fit-chat.max_tokens"
                  }
                ]
              }
            },
            "tools": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.tools"
              }
            },
            "tool_choice": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.tool_choice"
              }
            },
            "response_format": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.response_format"
              }
            },
            "stream": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.stream"
              }
            },
            "stop": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.stop"
              }
            },
            "seed": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.seed"
              }
            },
            "frequency_penalty": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.frequency_penalty"
              }
            },
            "presence_penalty": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.presence_penalty"
              }
            },
            "logprobs": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.logprobs"
              }
            },
            "top_logprobs": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.top_logprobs"
              }
            },
            "user": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-chat.user"
              }
            }
          }
        },
        "agent": {
          "method": "POST",
          "path": "/v1/chat/completions",
          "contentType": "application/json",
          "body": {
            "$merge": [
              {
                "$ref": "request.extra.agent.chatCompletion"
              },
              {
                "model": {
                  "$ref": "request.model"
                }
              }
            ]
          }
        },
        "response": {
          "status": "succeeded",
          "textPaths": [
            "choices.0.message.content",
            "choices.0.text"
          ],
          "reasoningPaths": [
            "choices.0.message.reasoning_content"
          ],
          "usage": {
            "$ref": "response.usage"
          },
          "errorPaths": [
            "error.code"
          ],
          "messagePaths": [
            "error.message"
          ]
        },
        "agentResponse": {
          "textPaths": [
            "choices.0.message.content",
            "choices.0.text"
          ],
          "reasoningPaths": [
            "choices.0.message.reasoning_content"
          ],
          "toolCallsPath": "choices.0.message.tool_calls",
          "toolCallIdPaths": [
            "id"
          ],
          "toolCallNamePaths": [
            "function.name"
          ],
          "toolCallArgumentsPaths": [
            "function.arguments"
          ]
        }
      },
      {
        "id": "openai-fit-image",
        "label": "openai.fit · GPT 图片",
        "capabilities": [
          "image"
        ],
        "scopes": [
          "admin.system-channel",
          "user.custom-channel",
          "canvas",
          "creation",
          "agent"
        ],
        "baseUrl": "https://openai.fit",
        "requiresPublicMediaUrls": false,
        "auth": {
          "type": "bearer",
          "field": "apiKey"
        },
        "imageParameters": [
          {
            "name": "size",
            "label": "画幅 / 尺寸",
            "type": "string",
            "binding": "aspectRatio",
            "encoding": "pixels",
            "pricing": true
          },
          {
            "name": "quality",
            "label": "图片质量",
            "type": "string",
            "binding": "quality",
            "pricing": true
          },
          {
            "name": "count",
            "label": "生成数量",
            "type": "integer",
            "binding": "imageCount",
            "min": 1,
            "max": 100,
            "step": 1,
            "default": 1
          }
        ],
        "parameters": [
          {
            "name": "model",
            "type": "string",
            "required": true,
            "mapping": "model",
            "description": "图片模型 ID。"
          },
          {
            "name": "prompt",
            "type": "string",
            "required": true,
            "mapping": "prompt",
            "description": "图片提示词。"
          },
          {
            "name": "images",
            "type": "media[]",
            "required": false,
            "mapping": "provider image/reference fields",
            "description": "参考图或编辑源图，role 由业务层确定。"
          },
          {
            "name": "imageCount",
            "type": "integer",
            "required": false,
            "mapping": "n/sample_count",
            "description": "输出数量。"
          },
          {
            "name": "aspectRatio",
            "type": "string",
            "required": false,
            "mapping": "size/aspect_ratio",
            "description": "比例或尺寸，语义按协议说明。"
          },
          {
            "name": "resolution",
            "type": "string",
            "required": false,
            "mapping": "size",
            "description": "仅用于宿主选择像素尺寸与计价，不发送独立 resolution 字段。"
          },
          {
            "name": "quality",
            "type": "string",
            "required": false,
            "mapping": "quality",
            "description": "质量档位。"
          },
          {
            "name": "providerOptions",
            "type": "object",
            "required": false,
            "mapping": "provider-specific fields",
            "description": "插件命名空间内的厂商扩展字段。"
          }
        ],
        "create": {
          "method": "POST",
          "path": "/v1/images/generations",
          "pathTemplate": {
            "$if": {
              "condition": {
                "$gt": [
                  {
                    "$len": {
                      "$ref": "request.images"
                    }
                  },
                  0
                ]
              },
              "then": "/v1/images/edits",
              "else": "/v1/images/generations"
            }
          },
          "contentType": "application/json",
          "contentTypeTemplate": {
            "$if": {
              "condition": {
                "$and": [
                  {
                    "$gt": [
                      {
                        "$len": {
                          "$ref": "request.images"
                        }
                      },
                      0
                    ]
                  },
                  {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "gpt-image-2.5-flare-stable",
                        "gpt-image-2.5-sunburst-stable"
                      ]
                    ]
                  }
                ]
              },
              "then": "application/json",
              "else": {
                "$if": {
                  "condition": {
                    "$gt": [
                      {
                        "$len": {
                          "$ref": "request.images"
                        }
                      },
                      0
                    ]
                  },
                  "then": "multipart/form-data",
                  "else": "application/json"
                }
              }
            }
          },
          "files": [
            {
              "name": "image",
              "source": {
                "$if": {
                  "condition": {
                    "$and": [
                      {
                        "$gt": [
                          {
                            "$len": {
                              "$ref": "request.images"
                            }
                          },
                          0
                        ]
                      },
                      {
                        "$in": [
                          {
                            "$ref": "request.model"
                          },
                          [
                            "gpt-image-2.5-flare-stable",
                            "gpt-image-2.5-sunburst-stable"
                          ]
                        ]
                      }
                    ]
                  },
                  "then": null,
                  "else": {
                    "$sortByOrder": {
                      "$ref": "request.images"
                    }
                  }
                }
              },
              "filename": "reference.png"
            }
          ],
          "body": {
            "model": {
              "$ref": "request.model"
            },
            "prompt": {
              "$ref": "request.prompt"
            },
            "n": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$gt": [
                      {
                        "$ref": "request.imageCount"
                      },
                      0
                    ]
                  },
                  "then": {
                    "$ref": "request.imageCount"
                  },
                  "else": 1
                }
              }
            },
            "size": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$lower": {
                          "$trim": {
                            "$ref": "request.aspectRatio"
                          }
                        }
                      },
                      [
                        "",
                        "auto"
                      ]
                    ]
                  },
                  "then": null,
                  "else": {
                    "$ref": "request.aspectRatio"
                  }
                }
              }
            },
            "quality": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$lower": {
                          "$trim": {
                            "$ref": "request.quality"
                          }
                        }
                      },
                      [
                        "",
                        "auto"
                      ]
                    ]
                  },
                  "then": null,
                  "else": {
                    "$ref": "request.quality"
                  }
                }
              }
            },
            "response_format": "b64_json",
            "images": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$and": [
                      {
                        "$gt": [
                          {
                            "$len": {
                              "$ref": "request.images"
                            }
                          },
                          0
                        ]
                      },
                      {
                        "$in": [
                          {
                            "$ref": "request.model"
                          },
                          [
                            "gpt-image-2.5-flare-stable",
                            "gpt-image-2.5-sunburst-stable"
                          ]
                        ]
                      }
                    ]
                  },
                  "then": {
                    "$map": {
                      "from": {
                        "$sortByOrder": {
                          "$ref": "request.images"
                        }
                      },
                      "as": "media",
                      "in": {
                        "image_url": {
                          "$ref": "media.value"
                        }
                      }
                    }
                  },
                  "else": null
                }
              }
            }
          }
        },
        "response": {
          "status": "succeeded",
          "images": {
            "$map": {
              "from": {
                "$ref": "response.data"
              },
              "as": "item",
              "in": {
                "url": {
                  "$omitEmpty": {
                    "$ref": "item.url"
                  }
                },
                "b64_json": {
                  "$omitEmpty": {
                    "$ref": "item.b64_json"
                  }
                },
                "output_format": {
                  "$omitEmpty": {
                    "$coalesce": [
                      {
                        "$ref": "item.output_format"
                      },
                      {
                        "$ref": "response.output_format"
                      }
                    ]
                  }
                }
              }
            }
          },
          "usage": {
            "$ref": "response.usage"
          },
          "errorPaths": [
            "error.code"
          ],
          "messagePaths": [
            "error.message"
          ]
        },
        "validations": [
          {
            "assert": {
              "$eq": [
                {
                  "$len": {
                    "$filter": {
                      "from": {
                        "$sortByOrder": {
                          "$ref": "request.images"
                        }
                      },
                      "as": "media",
                      "where": {
                        "$in": [
                          {
                            "$ref": "media.role"
                          },
                          [
                            "mask"
                          ]
                        ]
                      }
                    }
                  }
                },
                0
              ]
            },
            "message": "此图片编辑协议接收参考原图，未配置蒙版编辑。"
          }
        ]
      },
      {
        "id": "openai-fit-gemini-image",
        "label": "openai.fit · Gemini 原生图片",
        "capabilities": [
          "image"
        ],
        "scopes": [
          "admin.system-channel",
          "user.custom-channel",
          "canvas",
          "creation",
          "agent"
        ],
        "baseUrl": "https://openai.fit",
        "requiresPublicMediaUrls": false,
        "auth": {
          "type": "bearer",
          "field": "apiKey"
        },
        "imageParameters": [
          {
            "name": "size",
            "label": "画幅比例",
            "type": "string",
            "binding": "aspectRatio",
            "encoding": "ratio",
            "values": [
              "1:1",
              "2:3",
              "3:2",
              "3:4",
              "4:3",
              "4:5",
              "5:4",
              "9:16",
              "16:9",
              "21:9"
            ],
            "default": "1:1"
          },
          {
            "name": "imageResolution",
            "label": "分辨率",
            "type": "string",
            "binding": "resolution",
            "values": [
              "1k",
              "2k",
              "4k"
            ],
            "default": "1k",
            "pricing": true
          },
          {
            "name": "count",
            "label": "生成数量",
            "type": "integer",
            "binding": "imageCount",
            "min": 1,
            "max": 1,
            "step": 1,
            "default": 1
          },
          {
            "name": "seed",
            "label": "随机种子",
            "type": "integer",
            "binding": "providerOptions.openai-fit-gemini-image.seed",
            "enabled": false
          },
          {
            "name": "temperature",
            "label": "随机程度",
            "type": "number",
            "binding": "providerOptions.openai-fit-gemini-image.temperature",
            "min": 0,
            "max": 2,
            "enabled": false
          }
        ],
        "parameters": [
          {
            "name": "model",
            "type": "string",
            "required": true,
            "mapping": "model",
            "description": "图片模型 ID。"
          },
          {
            "name": "prompt",
            "type": "string",
            "required": true,
            "mapping": "prompt",
            "description": "图片提示词。"
          },
          {
            "name": "images",
            "type": "media[]",
            "required": false,
            "mapping": "provider image/reference fields",
            "description": "参考图或编辑源图，role 由业务层确定。"
          },
          {
            "name": "imageCount",
            "type": "integer",
            "required": false,
            "mapping": "n/sample_count",
            "description": "输出数量。"
          },
          {
            "name": "aspectRatio",
            "type": "string",
            "required": false,
            "mapping": "size/aspect_ratio",
            "description": "比例或尺寸，语义按协议说明。"
          },
          {
            "name": "resolution",
            "type": "string",
            "required": false,
            "mapping": "resolution/imageSize",
            "description": "分辨率档位。"
          },
          {
            "name": "quality",
            "type": "string",
            "required": false,
            "mapping": "quality",
            "description": "质量档位。"
          },
          {
            "name": "providerOptions",
            "type": "object",
            "required": false,
            "mapping": "provider-specific fields",
            "description": "插件命名空间内的厂商扩展字段。"
          }
        ],
        "create": {
          "method": "POST",
          "path": "/v1beta/models/{{model}}:generateContent",
          "contentType": "application/json",
          "body": {
            "contents": [
              {
                "role": "user",
                "parts": {
                  "$concatArrays": [
                    [
                      {
                        "text": {
                          "$ref": "request.prompt"
                        }
                      }
                    ],
                    {
                      "$map": {
                        "from": {
                          "$ref": "request.images"
                        },
                        "as": "media",
                        "in": {
                          "$if": {
                            "condition": {
                              "$ref": "media.dataUrl"
                            },
                            "then": {
                              "inlineData": {
                                "mimeType": {
                                  "$dataMime": {
                                    "$ref": "media.dataUrl"
                                  }
                                },
                                "data": {
                                  "$dataPayload": {
                                    "$ref": "media.dataUrl"
                                  }
                                }
                              }
                            },
                            "else": {
                              "fileData": {
                                "mimeType": {
                                  "$omitEmpty": {
                                    "$ref": "media.mimeType"
                                  }
                                },
                                "fileUri": {
                                  "$ref": "media.url"
                                }
                              }
                            }
                          }
                        }
                      }
                    }
                  ]
                }
              }
            ],
            "generationConfig": {
              "responseModalities": {
                "$coalesce": [
                  {
                    "$ref": "request.providerOptions.openai-fit-gemini-image.responseModalities"
                  },
                  [
                    "TEXT",
                    "IMAGE"
                  ]
                ]
              },
              "imageConfig": {
                "aspectRatio": {
                  "$omitEmpty": {
                    "$ref": "request.aspectRatio"
                  }
                },
                "imageSize": {
                  "$omitEmpty": {
                    "$coalesce": [
                      {
                        "$switch": {
                          "cases": [
                            {
                              "when": {
                                "$in": [
                                  {
                                    "$lower": {
                                      "$ref": "request.quality"
                                    }
                                  },
                                  [
                                    "1k",
                                    "low"
                                  ]
                                ]
                              },
                              "then": "1K"
                            },
                            {
                              "when": {
                                "$in": [
                                  {
                                    "$lower": {
                                      "$ref": "request.quality"
                                    }
                                  },
                                  [
                                    "2k",
                                    "medium"
                                  ]
                                ]
                              },
                              "then": "2K"
                            },
                            {
                              "when": {
                                "$in": [
                                  {
                                    "$lower": {
                                      "$ref": "request.quality"
                                    }
                                  },
                                  [
                                    "4k",
                                    "high"
                                  ]
                                ]
                              },
                              "then": "4K"
                            }
                          ],
                          "default": null
                        }
                      },
                      {
                        "$switch": {
                          "cases": [
                            {
                              "when": {
                                "$in": [
                                  {
                                    "$lower": {
                                      "$ref": "request.resolution"
                                    }
                                  },
                                  [
                                    "1k",
                                    "low"
                                  ]
                                ]
                              },
                              "then": "1K"
                            },
                            {
                              "when": {
                                "$in": [
                                  {
                                    "$lower": {
                                      "$ref": "request.resolution"
                                    }
                                  },
                                  [
                                    "2k",
                                    "medium"
                                  ]
                                ]
                              },
                              "then": "2K"
                            },
                            {
                              "when": {
                                "$in": [
                                  {
                                    "$lower": {
                                      "$ref": "request.resolution"
                                    }
                                  },
                                  [
                                    "4k",
                                    "high"
                                  ]
                                ]
                              },
                              "then": "4K"
                            }
                          ],
                          "default": null
                        }
                      }
                    ]
                  }
                }
              },
              "temperature": {
                "$omitEmpty": {
                  "$ref": "request.providerOptions.openai-fit-gemini-image.temperature"
                }
              },
              "topP": {
                "$omitEmpty": {
                  "$ref": "request.providerOptions.openai-fit-gemini-image.topP"
                }
              },
              "topK": {
                "$omitEmpty": {
                  "$ref": "request.providerOptions.openai-fit-gemini-image.topK"
                }
              },
              "seed": {
                "$omitEmpty": {
                  "$ref": "request.providerOptions.openai-fit-gemini-image.seed"
                }
              },
              "candidateCount": 1
            },
            "safetySettings": {
              "$omitEmpty": {
                "$ref": "request.providerOptions.openai-fit-gemini-image.safetySettings"
              }
            },
            "systemInstruction": {
              "$omitEmpty": {
                "$coalesce": [
                  {
                    "$ref": "request.providerOptions.openai-fit-gemini-image.systemInstruction"
                  },
                  {
                    "$if": {
                      "condition": {
                        "$ref": "request.instructions"
                      },
                      "then": {
                        "parts": [
                          {
                            "text": {
                              "$ref": "request.instructions"
                            }
                          }
                        ]
                      },
                      "else": null
                    }
                  }
                ]
              }
            }
          }
        },
        "response": {
          "status": "succeeded",
          "images": {
            "$map": {
              "from": {
                "$filter": {
                  "from": {
                    "$ref": "response.candidates.0.content.parts"
                  },
                  "as": "part",
                  "where": {
                    "$and": [
                      {
                        "$or": [
                          {
                            "$ref": "part.inlineData"
                          },
                          {
                            "$ref": "part.inline_data"
                          }
                        ]
                      },
                      {
                        "$ne": [
                          {
                            "$ref": "part.thought"
                          },
                          true
                        ]
                      }
                    ]
                  }
                }
              },
              "as": "part",
              "in": {
                "dataUrl": {
                  "$concat": [
                    "data:",
                    {
                      "$coalesce": [
                        {
                          "$ref": "part.inlineData.mimeType"
                        },
                        {
                          "$ref": "part.inline_data.mime_type"
                        },
                        "image/png"
                      ]
                    },
                    ";base64,",
                    {
                      "$coalesce": [
                        {
                          "$ref": "part.inlineData.data"
                        },
                        {
                          "$ref": "part.inline_data.data"
                        }
                      ]
                    }
                  ]
                }
              }
            }
          },
          "text": {
            "$map": {
              "from": {
                "$filter": {
                  "from": {
                    "$ref": "response.candidates.0.content.parts"
                  },
                  "as": "part",
                  "where": {
                    "$and": [
                      {
                        "$ref": "part.text"
                      },
                      {
                        "$ne": [
                          {
                            "$ref": "part.thought"
                          },
                          true
                        ]
                      }
                    ]
                  }
                }
              },
              "as": "part",
              "in": {
                "$ref": "part.text"
              }
            }
          },
          "usage": {
            "$ref": "response.usageMetadata"
          },
          "errorPaths": [
            "error.code"
          ],
          "messagePaths": [
            "error.message"
          ]
        }
      },
      {
        "id": "openai-fit-video",
        "label": "openai.fit · 视频任务",
        "capabilities": [
          "video"
        ],
        "scopes": [
          "admin.system-channel",
          "user.custom-channel",
          "canvas",
          "creation",
          "agent"
        ],
        "baseUrl": "https://openai.fit",
        "requiresPublicMediaUrls": true,
        "auth": {
          "type": "bearer",
          "field": "apiKey"
        },
        "videoReferences": {
          "layout": "images",
          "token": "参考图{n}"
        },
        "parameters": [
          {
            "name": "model",
            "type": "string",
            "required": true,
            "mapping": "model",
            "description": "视频模型 ID。"
          },
          {
            "name": "prompt",
            "type": "string",
            "required": true,
            "mapping": "prompt/content/input",
            "description": "视频提示词。"
          },
          {
            "name": "images",
            "type": "media[]",
            "required": false,
            "mapping": "first/last/reference image",
            "description": "显式 role 图片输入。"
          },
          {
            "name": "videos",
            "type": "media[]",
            "required": false,
            "mapping": "reference video",
            "description": "参考视频。"
          },
          {
            "name": "audios",
            "type": "media[]",
            "required": false,
            "mapping": "reference audio/voice",
            "description": "参考音频或音色。"
          },
          {
            "name": "duration",
            "type": "integer",
            "required": false,
            "mapping": "duration/seconds",
            "description": "时长秒数。"
          },
          {
            "name": "aspectRatio",
            "type": "string",
            "required": false,
            "mapping": "ratio/aspect_ratio/size",
            "description": "画幅比例或尺寸。"
          },
          {
            "name": "resolution",
            "type": "string",
            "required": false,
            "mapping": "resolution",
            "description": "分辨率档位。"
          },
          {
            "name": "generateAudio",
            "type": "boolean",
            "required": false,
            "mapping": "generate_audio",
            "description": "是否生成音频。"
          }
        ],
        "create": {
          "method": "POST",
          "path": "/v1/videos",
          "contentType": "application/json",
          "body": {
            "model": {
              "$ref": "request.model"
            },
            "prompt": {
              "$ref": "request.prompt"
            },
            "seconds": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$not": {
                      "$in": [
                        {
                          "$ref": "request.model"
                        },
                        [
                          "seedance 2.0 fast-GT",
                          "seedance 2.0 fast-OvO",
                          "seedance 2.0 fast-OvO-Pack",
                          "seedance 2.0 mini-GT",
                          "seedance 2.0 mini-OvO",
                          "seedance 2.0 mini-OvO-Pack",
                          "seedance2.0 fast stable",
                          "seedance2.0 fast Zeus",
                          "seedance2.0 mini Love",
                          "seedance2.0 mini stable",
                          "seedance 2.5-GT",
                          "minimax H3-self",
                          "wan3.0-video"
                        ]
                      ]
                    }
                  },
                  "then": {
                    "$ref": "request.output.duration"
                  },
                  "else": null
                }
              }
            },
            "duration": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "seedance 2.0 fast-GT",
                        "seedance 2.0 fast-OvO",
                        "seedance 2.0 fast-OvO-Pack",
                        "seedance 2.0 mini-GT",
                        "seedance 2.0 mini-OvO",
                        "seedance 2.0 mini-OvO-Pack",
                        "seedance2.0 fast stable",
                        "seedance2.0 fast Zeus",
                        "seedance2.0 mini Love",
                        "seedance2.0 mini stable",
                        "seedance 2.5-GT",
                        "minimax H3-self",
                        "wan3.0-video"
                      ]
                    ]
                  },
                  "then": {
                    "$ref": "request.output.duration"
                  },
                  "else": null
                }
              }
            },
            "ratio": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$not": {
                      "$in": [
                        {
                          "$ref": "request.model"
                        },
                        [
                          "minimax H3-self"
                        ]
                      ]
                    }
                  },
                  "then": {
                    "$ref": "request.output.aspectRatio"
                  },
                  "else": null
                }
              }
            },
            "resolution": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "seedance2.0 fast Deneb",
                        "minimax H3",
                        "minimax H3 768 Spica",
                        "minimax-h3-768-vega",
                        "minimax-h3-chovy",
                        "minimax-H3-super",
                        "wan3.0-video",
                        "wan3.0-video-GT",
                        "wan3.0-video-prime-fomalhaut"
                      ]
                    ]
                  },
                  "then": {
                    "$upper": {
                      "$ref": "request.output.resolution"
                    }
                  },
                  "else": {
                    "$ref": "request.output.resolution"
                  }
                }
              }
            },
            "image_urls": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$not": {
                      "$in": [
                        {
                          "$ref": "request.model"
                        },
                        [
                          "kling-4.5-girtab",
                          "minimax H3-self",
                          "seedance 2.0 fast-GT",
                          "seedance 2.0 fast-OvO",
                          "seedance 2.0 fast-OvO-Pack",
                          "seedance 2.0 mini-GT",
                          "seedance 2.0 mini-OvO",
                          "seedance 2.0 mini-OvO-Pack",
                          "seedance2.0 fast Zeus",
                          "seedance2.0 fast stable",
                          "seedance2.0 mini Love",
                          "seedance2.0 mini stable",
                          "wan3.0-video"
                        ]
                      ]
                    }
                  },
                  "then": {
                    "$if": {
                      "condition": {
                        "$in": [
                          {
                            "$ref": "request.model"
                          },
                          [
                            "seedance 2.5-GT Pro"
                          ]
                        ]
                      },
                      "then": {
                        "$map": {
                          "from": {
                            "$filter": {
                              "from": {
                                "$sortByOrder": {
                                  "$ref": "request.images"
                                }
                              },
                              "as": "media",
                              "where": {
                                "$in": [
                                  {
                                    "$ref": "media.role"
                                  },
                                  [
                                    "",
                                    "reference_image"
                                  ]
                                ]
                              }
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      "else": {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      }
                    }
                  },
                  "else": null
                }
              }
            },
            "video_urls": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$not": {
                      "$in": [
                        {
                          "$ref": "request.model"
                        },
                        [
                          "kling-4.5-girtab",
                          "minimax H3-self",
                          "seedance 2.0 fast-GT",
                          "seedance 2.0 fast-OvO",
                          "seedance 2.0 fast-OvO-Pack",
                          "seedance 2.0 mini-GT",
                          "seedance 2.0 mini-OvO",
                          "seedance 2.0 mini-OvO-Pack",
                          "seedance2.0 fast Zeus",
                          "seedance2.0 fast stable",
                          "seedance2.0 mini Love",
                          "seedance2.0 mini stable",
                          "wan3.0-video"
                        ]
                      ]
                    }
                  },
                  "then": {
                    "$map": {
                      "from": {
                        "$sortByOrder": {
                          "$ref": "request.videos"
                        }
                      },
                      "as": "media",
                      "in": {
                        "$ref": "media.url"
                      }
                    }
                  },
                  "else": null
                }
              }
            },
            "audio_urls": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$not": {
                      "$in": [
                        {
                          "$ref": "request.model"
                        },
                        [
                          "kling-4.5-girtab",
                          "minimax H3-self",
                          "seedance 2.0 fast-GT",
                          "seedance 2.0 fast-OvO",
                          "seedance 2.0 fast-OvO-Pack",
                          "seedance 2.0 mini-GT",
                          "seedance 2.0 mini-OvO",
                          "seedance 2.0 mini-OvO-Pack",
                          "seedance2.0 fast Zeus",
                          "seedance2.0 fast stable",
                          "seedance2.0 mini Love",
                          "seedance2.0 mini stable",
                          "wan3.0-video"
                        ]
                      ]
                    }
                  },
                  "then": {
                    "$map": {
                      "from": {
                        "$sortByOrder": {
                          "$ref": "request.audios"
                        }
                      },
                      "as": "media",
                      "in": {
                        "$ref": "media.url"
                      }
                    }
                  },
                  "else": null
                }
              }
            },
            "first_frame": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "seedance 2.5-GT Pro"
                      ]
                    ]
                  },
                  "then": {
                    "$first": {
                      "$map": {
                        "from": {
                          "$filter": {
                            "from": {
                              "$sortByOrder": {
                                "$ref": "request.images"
                              }
                            },
                            "as": "media",
                            "where": {
                              "$in": [
                                {
                                  "$ref": "media.role"
                                },
                                [
                                  "first_frame"
                                ]
                              ]
                            }
                          }
                        },
                        "as": "media",
                        "in": {
                          "$ref": "media.url"
                        }
                      }
                    }
                  },
                  "else": null
                }
              }
            },
            "last_frame": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "seedance 2.5-GT Pro"
                      ]
                    ]
                  },
                  "then": {
                    "$first": {
                      "$map": {
                        "from": {
                          "$filter": {
                            "from": {
                              "$sortByOrder": {
                                "$ref": "request.images"
                              }
                            },
                            "as": "media",
                            "where": {
                              "$in": [
                                {
                                  "$ref": "media.role"
                                },
                                [
                                  "last_frame"
                                ]
                              ]
                            }
                          }
                        },
                        "as": "media",
                        "in": {
                          "$ref": "media.url"
                        }
                      }
                    }
                  },
                  "else": null
                }
              }
            },
            "image_url": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "kling-4.5-girtab"
                      ]
                    ]
                  },
                  "then": {
                    "$first": {
                      "$map": {
                        "from": {
                          "$filter": {
                            "from": {
                              "$sortByOrder": {
                                "$ref": "request.images"
                              }
                            },
                            "as": "media",
                            "where": {
                              "$in": [
                                {
                                  "$ref": "media.role"
                                },
                                [
                                  "",
                                  "reference_image",
                                  "first_frame"
                                ]
                              ]
                            }
                          }
                        },
                        "as": "media",
                        "in": {
                          "$ref": "media.url"
                        }
                      }
                    }
                  },
                  "else": null
                }
              }
            },
            "last_frame_image_url": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "kling-4.5-girtab"
                      ]
                    ]
                  },
                  "then": {
                    "$first": {
                      "$map": {
                        "from": {
                          "$filter": {
                            "from": {
                              "$sortByOrder": {
                                "$ref": "request.images"
                              }
                            },
                            "as": "media",
                            "where": {
                              "$in": [
                                {
                                  "$ref": "media.role"
                                },
                                [
                                  "last_frame"
                                ]
                              ]
                            }
                          }
                        },
                        "as": "media",
                        "in": {
                          "$ref": "media.url"
                        }
                      }
                    }
                  },
                  "else": null
                }
              }
            },
            "content": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$and": [
                      {
                        "$or": [
                          {
                            "$gt": [
                              {
                                "$len": {
                                  "$ref": "request.images"
                                }
                              },
                              0
                            ]
                          },
                          {
                            "$gt": [
                              {
                                "$len": {
                                  "$ref": "request.videos"
                                }
                              },
                              0
                            ]
                          },
                          {
                            "$gt": [
                              {
                                "$len": {
                                  "$ref": "request.audios"
                                }
                              },
                              0
                            ]
                          }
                        ]
                      },
                      {
                        "$in": [
                          {
                            "$ref": "request.model"
                          },
                          [
                            "seedance 2.0 fast-GT",
                            "seedance 2.0 fast-OvO",
                            "seedance 2.0 fast-OvO-Pack",
                            "seedance 2.0 mini-GT",
                            "seedance 2.0 mini-OvO",
                            "seedance 2.0 mini-OvO-Pack",
                            "seedance2.0 fast stable",
                            "seedance2.0 fast Zeus",
                            "seedance2.0 mini Love",
                            "seedance2.0 mini stable"
                          ]
                        ]
                      }
                    ]
                  },
                  "then": {
                    "$concatArrays": [
                      [
                        {
                          "type": "text",
                          "text": {
                            "$ref": "request.prompt"
                          }
                        }
                      ],
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "type": "image_url",
                            "image_url": {
                              "url": {
                                "$ref": "media.url"
                              }
                            },
                            "role": {
                              "$coalesce": [
                                {
                                  "$ref": "media.role"
                                },
                                "reference_image"
                              ]
                            }
                          }
                        }
                      },
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.videos"
                            }
                          },
                          "as": "media",
                          "in": {
                            "type": "video_url",
                            "video_url": {
                              "url": {
                                "$ref": "media.url"
                              }
                            },
                            "role": "reference_video"
                          }
                        }
                      },
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.audios"
                            }
                          },
                          "as": "media",
                          "in": {
                            "type": "audio_url",
                            "audio_url": {
                              "url": {
                                "$ref": "media.url"
                              }
                            },
                            "role": "reference_audio"
                          }
                        }
                      }
                    ]
                  },
                  "else": null
                }
              }
            },
            "media": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "wan3.0-video"
                      ]
                    ]
                  },
                  "then": {
                    "$concatArrays": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "type": {
                              "$coalesce": [
                                {
                                  "$ref": "media.role"
                                },
                                "reference_image"
                              ]
                            },
                            "url": {
                              "$ref": "media.url"
                            }
                          }
                        }
                      },
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.videos"
                            }
                          },
                          "as": "media",
                          "in": {
                            "type": "reference_video",
                            "url": {
                              "$ref": "media.url"
                            },
                            "duration_seconds": {
                              "$omitEmpty": {
                                "$ref": "media.metadata.durationSeconds"
                              }
                            }
                          }
                        }
                      },
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.audios"
                            }
                          },
                          "as": "media",
                          "in": {
                            "type": "reference_audio",
                            "url": {
                              "$ref": "media.url"
                            },
                            "duration_seconds": {
                              "$omitEmpty": {
                                "$ref": "media.metadata.durationSeconds"
                              }
                            }
                          }
                        }
                      }
                    ]
                  },
                  "else": null
                }
              }
            },
            "generate_audio": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "seedance 2.0 fast-GT",
                        "seedance 2.0 fast-OvO",
                        "seedance 2.0 fast-OvO-Pack",
                        "seedance 2.0 mini-GT",
                        "seedance 2.0 mini-OvO",
                        "seedance 2.0 mini-OvO-Pack",
                        "seedance2.0 fast stable",
                        "seedance2.0 fast Zeus",
                        "seedance2.0 mini Love",
                        "seedance2.0 mini stable"
                      ]
                    ]
                  },
                  "then": {
                    "$ref": "request.output.generateAudio"
                  },
                  "else": null
                }
              }
            },
            "ref_image_0": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      0
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_1": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      1
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_2": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      2
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_3": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      3
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_4": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      4
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_5": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      5
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_6": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      6
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_7": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      7
                    ]
                  },
                  "else": null
                }
              }
            },
            "ref_image_8": {
              "$omitEmpty": {
                "$if": {
                  "condition": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  },
                  "then": {
                    "$at": [
                      {
                        "$map": {
                          "from": {
                            "$sortByOrder": {
                              "$ref": "request.images"
                            }
                          },
                          "as": "media",
                          "in": {
                            "$ref": "media.url"
                          }
                        }
                      },
                      8
                    ]
                  },
                  "else": null
                }
              }
            }
          }
        },
        "poll": {
          "method": "GET",
          "path": "/v1/videos/{{taskId}}",
          "intervalSeconds": 15
        },
        "response": {
          "taskId": {
            "$coalesce": [
              {
                "$ref": "response.id"
              },
              {
                "$ref": "response.task_id"
              },
              {
                "$ref": "response.taskId"
              },
              {
                "$ref": "response.data.id"
              },
              {
                "$ref": "taskId"
              }
            ]
          },
          "status": {
            "$coalesce": [
              {
                "$ref": "response.status"
              },
              {
                "$ref": "response.state"
              },
              {
                "$ref": "response.data.status"
              },
              "pending"
            ]
          },
          "message": {
            "$coalesce": [
              {
                "$ref": "response.error.message"
              },
              {
                "$ref": "response.message"
              },
              {
                "$ref": "response.fail_reason"
              }
            ]
          },
          "errorPaths": [
            "error.code"
          ],
          "messagePaths": [
            "error.message",
            "fail_reason",
            "message"
          ],
          "usage": {
            "$ref": "response.usage"
          }
        },
        "validations": [
          {
            "assert": {
              "$eq": [
                {
                  "$len": {
                    "$ref": "request.images"
                  }
                },
                {
                  "$len": {
                    "$filter": {
                      "from": {
                        "$sortByOrder": {
                          "$ref": "request.images"
                        }
                      },
                      "as": "media",
                      "where": {
                        "$in": [
                          {
                            "$ref": "media.role"
                          },
                          [
                            "",
                            "reference_image",
                            "first_frame",
                            "last_frame"
                          ]
                        ]
                      }
                    }
                  }
                }
              ]
            },
            "message": "请使用参考图、首帧或尾帧。"
          },
          {
            "assert": {
              "$or": [
                {
                  "$not": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "minimax H3-self"
                      ]
                    ]
                  }
                },
                {
                  "$lte": [
                    {
                      "$len": {
                        "$ref": "request.images"
                      }
                    },
                    9
                  ]
                }
              ]
            },
            "message": "此型号最多接受 9 张参考图。"
          },
          {
            "assert": {
              "$or": [
                {
                  "$not": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "kling-4.5-girtab"
                      ]
                    ]
                  }
                },
                {
                  "$and": [
                    {
                      "$lte": [
                        {
                          "$len": {
                            "$filter": {
                              "from": {
                                "$sortByOrder": {
                                  "$ref": "request.images"
                                }
                              },
                              "as": "media",
                              "where": {
                                "$in": [
                                  {
                                    "$ref": "media.role"
                                  },
                                  [
                                    "",
                                    "reference_image",
                                    "first_frame"
                                  ]
                                ]
                              }
                            }
                          }
                        },
                        1
                      ]
                    },
                    {
                      "$lte": [
                        {
                          "$len": {
                            "$filter": {
                              "from": {
                                "$sortByOrder": {
                                  "$ref": "request.images"
                                }
                              },
                              "as": "media",
                              "where": {
                                "$in": [
                                  {
                                    "$ref": "media.role"
                                  },
                                  [
                                    "last_frame"
                                  ]
                                ]
                              }
                            }
                          }
                        },
                        1
                      ]
                    },
                    {
                      "$or": [
                        {
                          "$eq": [
                            {
                              "$len": {
                                "$filter": {
                                  "from": {
                                    "$sortByOrder": {
                                      "$ref": "request.images"
                                    }
                                  },
                                  "as": "media",
                                  "where": {
                                    "$in": [
                                      {
                                        "$ref": "media.role"
                                      },
                                      [
                                        "last_frame"
                                      ]
                                    ]
                                  }
                                }
                              }
                            },
                            0
                          ]
                        },
                        {
                          "$eq": [
                            {
                              "$len": {
                                "$filter": {
                                  "from": {
                                    "$sortByOrder": {
                                      "$ref": "request.images"
                                    }
                                  },
                                  "as": "media",
                                  "where": {
                                    "$in": [
                                      {
                                        "$ref": "media.role"
                                      },
                                      [
                                        "",
                                        "reference_image",
                                        "first_frame"
                                      ]
                                    ]
                                  }
                                }
                              }
                            },
                            1
                          ]
                        }
                      ]
                    }
                  ]
                }
              ]
            },
            "message": "此可灵型号支持一张首帧，提供尾帧时必须同时提供首帧。"
          },
          {
            "assert": {
              "$or": [
                {
                  "$not": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "kling-4.0-flash-adara",
                        "kling-4.0-mimosa",
                        "kling-4.5-girtab",
                        "magi-2-albaldah",
                        "magi-2-rukbat",
                        "muse-cheap",
                        "pixverse-v7-menkib",
                        "seedance-2.0-albireo",
                        "seedance-2.0-alkaid",
                        "seedance-2.0-capella",
                        "seedance-2.0-fast-adhara",
                        "seedance-2.0-mini-evo",
                        "seedance-2.0-tania",
                        "seedance-2.6-flash-ukdah",
                        "seedance2.0 fast chovy",
                        "seedance2.0 fast Deneb",
                        "vidu-q4",
                        "seedance-2.5-albireo",
                        "seedance-2.5-dubhe",
                        "seedance-2.5-fast-albireo",
                        "seedance-2.5-hamal",
                        "seedance-2.5-merak",
                        "seedance-2.5-nekkar",
                        "seedance-2.5-omni",
                        "minimax H3",
                        "minimax H3 768 Spica",
                        "minimax H3-self",
                        "minimax-h3-768-vega",
                        "minimax-h3-chovy",
                        "minimax-H3-super",
                        "wan-4.0-albali",
                        "wan-4.0-alphirk",
                        "wan-4.0-chovy",
                        "wan3.0-video-GT",
                        "wan3.0-video-prime-fomalhaut"
                      ]
                    ]
                  }
                },
                {
                  "$eq": [
                    {
                      "$len": {
                        "$ref": "request.videos"
                      }
                    },
                    0
                  ]
                }
              ]
            },
            "message": "所选型号未开放此类参考素材，请核对型号能力。"
          },
          {
            "assert": {
              "$or": [
                {
                  "$not": {
                    "$in": [
                      {
                        "$ref": "request.model"
                      },
                      [
                        "gemini-omni-1.2-flash",
                        "kling-4.5-girtab",
                        "magi-2-albaldah",
                        "magi-2-rukbat",
                        "muse-cheap",
                        "pixverse-v7-alchiba",
                        "seedance-2.0-alkaid",
                        "seedance-2.0-capella",
                        "seedance-2.0-fast-adhara",
                        "seedance-2.0-mini-evo",
                        "seedance-2.0-tania",
                        "seedance-2.6-flash-achird",
                        "seedance2.0 fast chovy",
                        "seedance2.0 fast Deneb",
                        "seedance-2.5-fast-albireo",
                        "seedance-2.5-hamal",
                        "seedance-2.5-nekkar",
                        "minimax H3",
                        "minimax H3-self",
                        "minimax-h3-768-vega",
                        "minimax-H3-super",
                        "wan-4.0-albali"
                      ]
                    ]
                  }
                },
                {
                  "$eq": [
                    {
                      "$len": {
                        "$ref": "request.audios"
                      }
                    },
                    0
                  ]
                }
              ]
            },
            "message": "所选型号未开放此类参考素材，请核对型号能力。"
          }
        ],
        "result": {
          "method": "GET",
          "path": "/v1/videos/{{taskId}}/content",
          "headers": {
            "Accept": "video/mp4"
          }
        }
      }
    ]
  },
  "documentation": "<当前插件的完整 documentation，由 README.md 与 docs/interface.md 拼接而成；为避免 JSON 递归，此处不重复展开正文。>"
}
```
<!-- YINGCE_MANIFEST_CONTRACT_END -->
