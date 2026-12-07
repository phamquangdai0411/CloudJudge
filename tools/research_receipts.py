"""k6 metric formats: absent/invalid data must never become a successful zero rate."""
import math

def metric_values(summary, key):
    item=summary.get('metrics',{}).get(key,{})
    if not isinstance(item,dict):return {}
    values=item.get('values',item)
    return values if isinstance(values,dict) else {}

def metric_rate(summary,key):
    item=metric_values(summary,key)
    value=item.get('rate',item.get('value'))
    if isinstance(value,bool) or not isinstance(value,(int,float)) or not math.isfinite(value) or not 0<=value<=1:return None
    return value
