import * as aws from "@pulumi/aws";
import * as pulumi from "@pulumi/pulumi";

import { resourceName } from "../common/naming";
import { childResourceOptions } from "../common/options";
import { mergeTags, type Tags } from "../common/tags";
import { assertCondition, assertUnique } from "../common/validation";

export interface LoadBalancerTargetGroupHealthCheck {
  enabled?: boolean;
  healthyThreshold?: number;
  interval?: number;
  matcher?: string;
  path?: string;
  port?: string;
  protocol?: string;
  timeout?: number;
  unhealthyThreshold?: number;
}

export interface AlbTargetGroupConfig {
  name: string;
  port: number;
  protocol: "HTTP" | "HTTPS";
  targetType?: "instance" | "ip" | "lambda";
  healthCheck?: LoadBalancerTargetGroupHealthCheck;
}

export interface NlbTargetGroupConfig {
  name: string;
  port: number;
  protocol: "TCP" | "TLS" | "UDP" | "TCP_UDP";
  targetType?: "instance" | "ip";
  healthCheck?: LoadBalancerTargetGroupHealthCheck;
}

export interface AlbListenerConfig {
  port: number;
  protocol: "HTTP" | "HTTPS";
  certificateArn?: pulumi.Input<string>;
  defaultTargetGroup: string;
}

export interface NlbListenerConfig {
  port: number;
  protocol: "TCP" | "TLS" | "UDP" | "TCP_UDP";
  certificateArn?: pulumi.Input<string>;
  defaultTargetGroup: string;
}

export interface AlbDeploymentArgs {
  kind: "alb";
  vpcId?: pulumi.Input<string>;
  subnetIds: pulumi.Input<string>[];
  securityGroupIds: pulumi.Input<string>[];
  internal?: boolean;
  deletionProtection?: boolean;
  dropInvalidHeaderFields?: boolean;
  targetGroups: AlbTargetGroupConfig[];
  listeners: AlbListenerConfig[];
  tags?: Tags;
}

export interface NlbDeploymentArgs {
  kind: "nlb";
  vpcId?: pulumi.Input<string>;
  subnetIds: pulumi.Input<string>[];
  internal?: boolean;
  deletionProtection?: boolean;
  crossZoneLoadBalancing?: boolean;
  targetGroups: NlbTargetGroupConfig[];
  listeners: NlbListenerConfig[];
  tags?: Tags;
}

export type LoadBalancerDeploymentArgs = AlbDeploymentArgs | NlbDeploymentArgs;

const DEFAULT_TAGS: Tags = {
  ManagedBy: "pulumi",
  BuildingBlock: "LoadBalancerDeployment",
};

export class LoadBalancerDeployment extends pulumi.ComponentResource {
  public readonly loadBalancerArn: pulumi.Output<string>;
  public readonly loadBalancerDnsName: pulumi.Output<string>;
  public readonly loadBalancerZoneId: pulumi.Output<string>;
  public readonly targetGroupArns: Record<string, pulumi.Output<string>>;
  public readonly listenerArns: pulumi.Output<string>[];

  constructor(
    name: string,
    args: LoadBalancerDeploymentArgs,
    opts?: pulumi.ComponentResourceOptions,
  ) {
    super(
      "aws-building-blocks:deployments:LoadBalancerDeployment",
      name,
      args,
      opts,
    );

    assertCondition(args.subnetIds.length > 0, "subnetIds must not be empty.");
    assertCondition(
      args.targetGroups.length > 0,
      "At least one target group must be configured.",
    );
    assertCondition(
      args.listeners.length > 0,
      "At least one listener must be configured.",
    );

    assertUnique(
      args.targetGroups.map((targetGroup) => targetGroup.name),
      "target group name",
    );

    if (args.kind === "alb") {
      assertCondition(
        args.securityGroupIds.length > 0,
        "securityGroupIds are required for ALB.",
      );
    }

    const childOpts = childResourceOptions(this, opts);
    const tags = mergeTags(DEFAULT_TAGS, args.tags);

    const loadBalancer = new aws.lb.LoadBalancer(
      resourceName(name, "lb", 32),
      {
        loadBalancerType: args.kind === "alb" ? "application" : "network",
        subnets: args.subnetIds,
        securityGroups: args.kind === "alb" ? args.securityGroupIds : undefined,
        internal: args.internal ?? false,
        enableDeletionProtection: args.deletionProtection ?? true,
        enableCrossZoneLoadBalancing:
          args.kind === "nlb" ? args.crossZoneLoadBalancing ?? true : undefined,
        dropInvalidHeaderFields:
          args.kind === "alb" ? args.dropInvalidHeaderFields ?? true : undefined,
        tags,
      },
      childOpts,
    );

    const resolvedVpcId =
      args.vpcId ?? aws.ec2.getSubnetOutput({ id: args.subnetIds[0] }).vpcId;

    const targetGroups = new Map<string, aws.lb.TargetGroup>();

    for (const targetGroupConfig of args.targetGroups) {
      const targetType = targetGroupConfig.targetType ?? "instance";

      if (args.kind === "nlb") {
        assertCondition(
          targetType !== "lambda",
          `Target group '${targetGroupConfig.name}' cannot use lambda target type on NLB.`,
        );
      }

      const targetGroup = new aws.lb.TargetGroup(
        resourceName(name, `tg-${targetGroupConfig.name}`, 32),
        {
          name: resourceName(name, `tg-${targetGroupConfig.name}`, 32),
          targetType,
          port: targetType === "lambda" ? undefined : targetGroupConfig.port,
          protocol:
            targetType === "lambda" ? undefined : targetGroupConfig.protocol,
          vpcId: targetType === "lambda" ? undefined : resolvedVpcId,
          healthCheck: targetGroupConfig.healthCheck
            ? {
                enabled: targetGroupConfig.healthCheck.enabled,
                healthyThreshold: targetGroupConfig.healthCheck.healthyThreshold,
                interval: targetGroupConfig.healthCheck.interval,
                matcher: targetGroupConfig.healthCheck.matcher,
                path: targetGroupConfig.healthCheck.path,
                port: targetGroupConfig.healthCheck.port,
                protocol: targetGroupConfig.healthCheck.protocol,
                timeout: targetGroupConfig.healthCheck.timeout,
                unhealthyThreshold:
                  targetGroupConfig.healthCheck.unhealthyThreshold,
              }
            : undefined,
          tags: mergeTags(tags, { TargetGroup: targetGroupConfig.name }),
        },
        childOpts,
      );

      targetGroups.set(targetGroupConfig.name, targetGroup);
    }

    const listenerArns: pulumi.Output<string>[] = [];

    for (const listenerConfig of args.listeners) {
      const targetGroup = targetGroups.get(listenerConfig.defaultTargetGroup);

      assertCondition(
        !!targetGroup,
        `Listener defaultTargetGroup '${listenerConfig.defaultTargetGroup}' does not exist.`,
      );

      if (
        (listenerConfig.protocol === "HTTPS" ||
          listenerConfig.protocol === "TLS") &&
        !listenerConfig.certificateArn
      ) {
        throw new Error(
          `Listener on port ${listenerConfig.port} requires certificateArn for ${listenerConfig.protocol}.`,
        );
      }

      const listener = new aws.lb.Listener(
        resourceName(name, `listener-${listenerConfig.port}`, 32),
        {
          loadBalancerArn: loadBalancer.arn,
          port: listenerConfig.port,
          protocol: listenerConfig.protocol,
          certificateArn: listenerConfig.certificateArn,
          defaultActions: [
            {
              type: "forward",
              targetGroupArn: targetGroup.arn,
            },
          ],
          tags: mergeTags(tags, { ListenerPort: `${listenerConfig.port}` }),
        },
        childOpts,
      );

      listenerArns.push(listener.arn);
    }

    const targetGroupArns: Record<string, pulumi.Output<string>> = {};
    for (const [targetGroupName, targetGroup] of targetGroups.entries()) {
      targetGroupArns[targetGroupName] = targetGroup.arn;
    }

    this.loadBalancerArn = loadBalancer.arn;
    this.loadBalancerDnsName = loadBalancer.dnsName;
    this.loadBalancerZoneId = loadBalancer.zoneId;
    this.targetGroupArns = targetGroupArns;
    this.listenerArns = listenerArns;

    this.registerOutputs({
      loadBalancerArn: this.loadBalancerArn,
      loadBalancerDnsName: this.loadBalancerDnsName,
      loadBalancerZoneId: this.loadBalancerZoneId,
      targetGroupArns: this.targetGroupArns,
      listenerArns: this.listenerArns,
    });
  }
}
